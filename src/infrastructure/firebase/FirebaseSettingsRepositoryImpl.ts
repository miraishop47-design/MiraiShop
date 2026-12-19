import { db, isMockFirebase } from './firebaseConfig';
import { doc, onSnapshot, setDoc, DocumentData } from 'firebase/firestore';

/**
 * Un solo documento de configuración (p. ej. configuracionCalculadora/energia):
 * suscribirse y guardarlo entero. En modo mock vive en localStorage.
 */
export class FirebaseSettingsRepositoryImpl<T> {
  private readonly mockKey: string;
  private readonly mockEvent: string;

  constructor(
    private readonly collectionName: string,
    private readonly docId: string,
    private readonly fromDoc: (data: DocumentData | undefined) => T
  ) {
    this.mockKey = `mock_${collectionName}_${docId}`;
    this.mockEvent = `mirai:${collectionName}-${docId}-updated`;
  }

  private getMock(): T {
    if (typeof window === 'undefined') return this.fromDoc(undefined);
    try {
      const raw = localStorage.getItem(this.mockKey);
      return this.fromDoc(raw ? JSON.parse(raw) : undefined);
    } catch {
      return this.fromDoc(undefined);
    }
  }

  subscribe(callback: (value: T) => void, onError?: (error: Error) => void): () => void {
    if (isMockFirebase) {
      callback(this.getMock());
      const handler = () => callback(this.getMock());
      window.addEventListener(this.mockEvent, handler);
      return () => window.removeEventListener(this.mockEvent, handler);
    }

    return onSnapshot(
      doc(db, this.collectionName, this.docId),
      (snap) => callback(this.fromDoc(snap.exists() ? snap.data() : undefined)),
      (error) => onError?.(error)
    );
  }

  async save(value: T): Promise<void> {
    if (isMockFirebase) {
      localStorage.setItem(this.mockKey, JSON.stringify(value));
      window.dispatchEvent(new CustomEvent(this.mockEvent));
      return;
    }

    await setDoc(doc(db, this.collectionName, this.docId), value as DocumentData);
  }
}
