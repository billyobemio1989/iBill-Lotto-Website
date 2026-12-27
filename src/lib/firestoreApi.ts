import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  DrawRecord,
  GameId,
  POOL_LOCK_MS,
  PoolLockRecord,
  TicketRecord,
  isGameId,
  parseIsoDate,
  validateNumbersForGame,
} from '../../shared/lotto.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

/**
 * Loads confirmed Firestore draws (and admin-visible pending/no_result draws when requested).
 */
export async function fetchFirestoreDraws(includeUnconfirmed = false, maxRows = 100): Promise<DrawRecord[]> {
  const path = 'draws';
  try {
    const q = includeUnconfirmed
      ? query(collection(db, path), orderBy('date', 'desc'), limit(maxRows))
      : query(
          collection(db, path),
          where('status', '==', 'confirmed'),
          orderBy('date', 'desc'),
          limit(maxRows)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: data.id,
        gameId: data.gameId as GameId,
        date: data.date,
        drawOrder: Array.isArray(data.drawOrder) ? data.drawOrder : [],
        sorted: Array.isArray(data.sorted) ? data.sorted : [],
        status: data.status,
        source: data.source,
        sourceUrl: data.sourceUrl,
        fetchedAt: data.fetchedAt,
        confirmedAt: data.confirmedAt,
        confirmedBy: data.confirmedBy,
        note: data.note,
      } as DrawRecord;
    });
  } catch (err) {
    // Public reads should fail gracefully to server/CSV data rather than crashing the view
    console.warn('Could not read Firestore draws:', err);
    return [];
  }
}

export async function saveDrawToFirestore(record: DrawRecord): Promise<void> {
  const path = `draws/${record.id}`;
  try {
    const ref = doc(db, 'draws', record.id);
    const payload: Record<string, unknown> = {
      id: record.id,
      gameId: record.gameId,
      date: record.date,
      drawOrder: record.drawOrder,
      sorted: record.sorted,
      status: record.status,
      source: record.source,
      sourceUrl: record.sourceUrl.slice(0, 300),
      fetchedAt: record.fetchedAt.slice(0, 40),
      updatedAt: serverTimestamp(),
    };
    if (record.confirmedAt) payload.confirmedAt = record.confirmedAt.slice(0, 40);
    if (record.confirmedBy) payload.confirmedBy = record.confirmedBy.slice(0, 120);
    if (record.note) payload.note = record.note.slice(0, 240);
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listUserTickets(userId: string): Promise<TicketRecord[]> {
  const path = `users/${userId}/tickets`;
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdAtVal =
        data.createdAt instanceof Timestamp
          ? data.createdAt.toDate().toISOString()
          : String(data.createdAt || '');
      return {
        id: d.id,
        userId: data.userId,
        gameId: data.gameId as GameId,
        targetDate: data.targetDate,
        numbers: Array.isArray(data.numbers) ? data.numbers : [],
        playType: data.playType,
        label: data.label,
        createdAt: createdAtVal,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserTicket(
  userId: string,
  input: {
    gameId: GameId;
    targetDate: string;
    numbers: number[];
    playType: 'standard6' | 'system12';
    label?: string;
  }
): Promise<TicketRecord> {
  if (!isGameId(input.gameId)) throw new Error('Invalid game selected.');
  if (!parseIsoDate(input.targetDate)) throw new Error('Invalid target date.');
  const expectedCount = input.playType === 'system12' ? 12 : 6;
  const validated = validateNumbersForGame(input.numbers, input.gameId, expectedCount);
  if (!validated.ok) throw new Error(validated.reason);

  const ticketId = `t_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${userId}/tickets/${ticketId}`;
  try {
    const payload: Record<string, unknown> = {
      userId,
      gameId: input.gameId,
      targetDate: input.targetDate,
      numbers: validated.sorted,
      playType: input.playType,
      createdAt: serverTimestamp(),
    };
    const trimmedLabel = input.label?.trim().slice(0, 80);
    if (trimmedLabel) payload.label = trimmedLabel;

    await setDoc(doc(db, 'users', userId, 'tickets', ticketId), payload);
    return {
      id: ticketId,
      userId,
      gameId: input.gameId,
      targetDate: input.targetDate,
      numbers: validated.sorted,
      playType: input.playType,
      label: trimmedLabel,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateUserTicketMeta(
  userId: string,
  ticketId: string,
  patch: { label?: string; targetDate?: string }
): Promise<void> {
  const path = `users/${userId}/tickets/${ticketId}`;
  try {
    const payload: Record<string, unknown> = {};
    if (patch.label !== undefined) payload.label = patch.label.trim().slice(0, 80);
    if (patch.targetDate !== undefined) {
      if (!parseIsoDate(patch.targetDate)) throw new Error('Invalid date.');
      payload.targetDate = patch.targetDate;
    }
    await updateDoc(doc(db, 'users', userId, 'tickets', ticketId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserTicket(userId: string, ticketId: string): Promise<void> {
  const path = `users/${userId}/tickets/${ticketId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'tickets', ticketId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function getFirestorePoolLock(
  userId: string,
  gameId: GameId
): Promise<PoolLockRecord | null> {
  const path = `users/${userId}/poolLocks/${gameId}`;
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'poolLocks', gameId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const lockedUntil =
      data.lockedUntil instanceof Timestamp
        ? data.lockedUntil.toDate().toISOString()
        : String(data.lockedUntil || '');
    const generatedAt =
      data.generatedAt instanceof Timestamp
        ? data.generatedAt.toDate().toISOString()
        : String(data.generatedAt || '');
    if (Date.now() >= Date.parse(lockedUntil)) return null;
    return {
      userId: data.userId,
      gameId: data.gameId as GameId,
      shuffledNumbers: data.shuffledNumbers,
      sortedNumbers: data.sortedNumbers,
      poolSignature: data.poolSignature,
      generatedAt,
      lockedUntil,
      drawCountAll: 0,
      drawCountRecent: 0,
      attempts: 1,
    };
  } catch (err) {
    console.warn('Could not read Firestore pool lock:', err);
    return null;
  }
}

export async function saveFirestorePoolLock(
  userId: string,
  lock: PoolLockRecord
): Promise<void> {
  const path = `users/${userId}/poolLocks/${lock.gameId}`;
  try {
    const ref = doc(db, 'users', userId, 'poolLocks', lock.gameId);
    const lockedUntilTs = Timestamp.fromMillis(Date.now() + POOL_LOCK_MS);
    await setDoc(ref, {
      userId,
      gameId: lock.gameId,
      shuffledNumbers: lock.shuffledNumbers,
      sortedNumbers: lock.sortedNumbers,
      poolSignature: lock.poolSignature,
      generatedAt: serverTimestamp(),
      lockedUntil: lockedUntilTs,
    });
  } catch (err) {
    // Non-fatal if already locked server-side in Firestore (server store already recorded lock)
    console.warn(`Firestore lock sync skipped for ${path}:`, err);
  }
}
