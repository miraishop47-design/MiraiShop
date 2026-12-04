import { CollectionRepository } from '../../domain/repositories/CollectionRepository';
import { db, isMockFirebase } from './firebaseConfig';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
  CollectionReference,
  DocumentData,
} from 'firebase/firestore';

/**
 * Colecciones que se guardan igual (filamentos, accesorios, pedidos manuales)
 * y solo cambian el nombre y los campos: comparten esta implementación.
 */
export class FirebaseCollectionRepositoryImpl<T extends { id: string }> implements CollectionRepository<T> {
  private readonly collectionRef: CollectionReference;
  private readonly mockKey: string;
  private readonly mockEvent: string;

  constructor(
    collectionName: string,
    private readonly fromDoc: (id: string, data: DocumentData) => T
  ) {
    this.collectionRef = collection(db, collectionName);
    this.mockKey = `mock_${collectionName}`;
    this.mockEvent = `mirai:${collectionName}-updated`;
  }

  // ─── Mock helpers ────────────────────────────────────────────────────────────

  private getMockAll(): T[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(this.mockKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private saveMockAll(items: T[]): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(this.mockKey, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(this.mockEvent));
  }

  // ─── Repository methods ──────────────────────────────────────────────────────

  subscribeToAll(callback: (items: T[]) => void, onError?: (error: Error) => void): () => void {
    if (isMockFirebase) {
      callback(this.getMockAll());
      const handler = () => callback(this.getMockAll());
      window.addEventListener(this.mockEvent, handler);
      return () => window.removeEventListener(this.mockEvent, handler);
    }

    return onSnapshot(
      this.collectionRef,
      (snap) => callback(snap.docs.map((d) => this.fromDoc(d.id, d.data()))),
      (error) => onError?.(error)
    );
  }

  async create(data: Omit<T, 'id'>): Promise<void> {
    if (isMockFirebase) {
      const id = Math.random().toString(36).substring(2, 11);
      this.saveMockAll([...this.getMockAll(), this.fromDoc(id, data)]);
      return;
    }

    await addDoc(this.collectionRef, data as DocumentData);
  }

  async update(id: string, changes: Partial<Omit<T, 'id'>>): Promise<void> {
    if (isMockFirebase) {
      this.saveMockAll(this.getMockAll().map((item) => (item.id === id ? { ...item, ...changes } : item)));
      return;
    }

    await updateDoc(doc(this.collectionRef, id), changes as DocumentData);
  }

  async delete(id: string): Promise<void> {
    if (isMockFirebase) {
      this.saveMockAll(this.getMockAll().filter((item) => item.id !== id));
      return;
    }

    await deleteDoc(doc(this.collectionRef, id));
  }
}
