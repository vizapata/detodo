/**
 * Minimal in-memory stand-in for the subset of the Firestore Admin API used by the app, so the test
 * suite runs without the emulator (which needs Java). Mirrors the rule that transactions must read
 * before they write.
 */
import type { Firestore } from '@google-cloud/firestore';

type Data = Record<string, unknown>;
type Op = '==' | 'array-contains';

const clone = <T>(v: T): T => structuredClone(v);

class Snap {
  constructor(
    readonly ref: FakeDocRef,
    private readonly value: Data | undefined,
  ) {}
  get id() {
    return this.ref.id;
  }
  get exists() {
    return this.value !== undefined;
  }
  data() {
    return this.value === undefined ? undefined : clone(this.value);
  }
}

class FakeDocRef {
  constructor(
    readonly db: FakeFirestore,
    readonly collectionName: string,
    readonly id: string,
  ) {}
  get path() {
    return `${this.collectionName}/${this.id}`;
  }
  async get() {
    return new Snap(this, this.db.read(this.collectionName, this.id));
  }
  async set(data: Data) {
    this.db.write(this.collectionName, this.id, data);
  }
  async update(patch: Data) {
    this.db.patch(this.collectionName, this.id, patch);
  }
  async delete() {
    this.db.remove(this.collectionName, this.id);
  }
}

class FakeQuery {
  constructor(
    readonly db: FakeFirestore,
    readonly collectionName: string,
    private readonly filters: { field: string; op: Op; value: unknown }[] = [],
    private readonly limitN?: number,
  ) {}
  where(field: string, op: Op, value: unknown) {
    return new FakeQuery(this.db, this.collectionName, [...this.filters, { field, op, value }], this.limitN);
  }
  limit(n: number) {
    return new FakeQuery(this.db, this.collectionName, this.filters, n);
  }
  async get() {
    const col = this.db.collections.get(this.collectionName) ?? new Map<string, Data>();
    let docs = [...col.entries()]
      .filter(([, d]) =>
        this.filters.every((f) => {
          const v = d[f.field];
          return f.op === '==' ? v === f.value : Array.isArray(v) && v.includes(f.value);
        }),
      )
      .map(([id]) => new Snap(new FakeDocRef(this.db, this.collectionName, id), col.get(id)));
    if (this.limitN !== undefined) docs = docs.slice(0, this.limitN);
    return { docs, empty: docs.length === 0, size: docs.length };
  }
}

class FakeCollection extends FakeQuery {
  doc(id?: string) {
    return new FakeDocRef(this.db, this.collectionName, id ?? this.db.newId());
  }
}

type WriteOp = () => void;

class FakeBatch {
  private ops: WriteOp[] = [];
  constructor(private readonly db: FakeFirestore) {}
  set(ref: FakeDocRef, data: Data) {
    this.ops.push(() => this.db.write(ref.collectionName, ref.id, data));
    return this;
  }
  update(ref: FakeDocRef, patch: Data) {
    this.ops.push(() => this.db.patch(ref.collectionName, ref.id, patch));
    return this;
  }
  delete(ref: FakeDocRef) {
    this.ops.push(() => this.db.remove(ref.collectionName, ref.id));
    return this;
  }
  async commit() {
    if (this.ops.length > 500) throw new Error('Batch exceeds 500 writes');
    this.ops.forEach((op) => op());
  }
}

class FakeTransaction {
  private ops: WriteOp[] = [];
  private wrote = false;
  constructor(private readonly db: FakeFirestore) {}
  private assertCanRead() {
    if (this.wrote) throw new Error('Firestore transactions require all reads to be executed before all writes.');
  }
  async get(target: FakeDocRef | FakeQuery) {
    this.assertCanRead();
    return target.get();
  }
  async getAll(...refs: FakeDocRef[]) {
    this.assertCanRead();
    return Promise.all(refs.map((r) => r.get()));
  }
  set(ref: FakeDocRef, data: Data) {
    this.wrote = true;
    this.ops.push(() => this.db.write(ref.collectionName, ref.id, data));
    return this;
  }
  update(ref: FakeDocRef, patch: Data) {
    this.wrote = true;
    this.ops.push(() => this.db.patch(ref.collectionName, ref.id, patch));
    return this;
  }
  delete(ref: FakeDocRef) {
    this.wrote = true;
    this.ops.push(() => this.db.remove(ref.collectionName, ref.id));
    return this;
  }
  commit() {
    if (this.ops.length > 500) throw new Error('Transaction exceeds 500 writes');
    this.ops.forEach((op) => op());
  }
}

export class FakeFirestore {
  readonly collections = new Map<string, Map<string, Data>>();
  private counter = 0;
  /** Serialises transactions, approximating Firestore's contention handling. */
  private lock: Promise<unknown> = Promise.resolve();

  newId() {
    return `id${(++this.counter).toString().padStart(6, '0')}`;
  }
  read(col: string, id: string) {
    return this.collections.get(col)?.get(id);
  }
  write(col: string, id: string, data: Data) {
    if (!this.collections.has(col)) this.collections.set(col, new Map());
    this.collections.get(col)!.set(id, clone(stripUndefined(data)));
  }
  patch(col: string, id: string, patch: Data) {
    const current = this.read(col, id);
    if (!current) throw new Error(`NOT_FOUND: no document to update: ${col}/${id}`);
    this.collections.get(col)!.set(id, { ...current, ...clone(stripUndefined(patch)) });
  }
  remove(col: string, id: string) {
    this.collections.get(col)?.delete(id);
  }
  count(col: string) {
    return this.collections.get(col)?.size ?? 0;
  }

  collection(name: string) {
    return new FakeCollection(this, name);
  }
  async getAll(...refs: FakeDocRef[]) {
    if (refs.length === 0) throw new Error('getAll requires at least one document reference');
    return Promise.all(refs.map((r) => r.get()));
  }
  batch() {
    return new FakeBatch(this);
  }
  runTransaction<T>(fn: (tx: FakeTransaction) => Promise<T>): Promise<T> {
    const run = async () => {
      const tx = new FakeTransaction(this);
      const out = await fn(tx);
      tx.commit();
      return out;
    };
    const result = this.lock.then(run, run);
    this.lock = result.catch(() => undefined);
    return result;
  }
}

function stripUndefined(data: Data): Data {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
}

export const createFakeDb = (): { fake: FakeFirestore; db: Firestore } => {
  const fake = new FakeFirestore();
  return { fake, db: fake as unknown as Firestore };
};
