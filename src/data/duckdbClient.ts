import * as duckdb from '@duckdb/duckdb-wasm';
import duckdbWasmMvp from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import duckdbWorkerMvp from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdbWasmEh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import duckdbWorkerEh from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

import type { TimedQueryResult } from '../domain/types';

export const PARQUET_VIRTUAL_FILENAME = 'dram_market.parquet';
export const DRAM_TABLE_NAME = 'dram_market';
export const DEFAULT_PARQUET_URL = '/data/dram_market.parquet';

export interface DuckDbBootTelemetry {
  readonly bundleVariant: 'eh' | 'mvp';
  readonly parquetBytes: number;
  readonly bootLatencyMs: number;
  readonly tableLoadLatencyMs: number;
}

export interface QueryOptions {
  readonly shouldRun?: () => boolean;
}

export class StaleQueryError extends Error {
  constructor() {
    super('Query superseded before execution');
    this.name = 'StaleQueryError';
  }
}

export interface DuckDbQueryExecutor {
  query<T extends Record<string, unknown>>(
    sql: string,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<T[]>>;
}

interface InternalClientState {
  readonly db: duckdb.AsyncDuckDB;
  readonly conn: duckdb.AsyncDuckDBConnection;
  readonly worker: Worker;
  readonly telemetry: DuckDbBootTelemetry;
}

const LOCAL_BUNDLES: duckdb.DuckDBBundles = {
  mvp: {
    mainModule: duckdbWasmMvp,
    mainWorker: duckdbWorkerMvp,
  },
  eh: {
    mainModule: duckdbWasmEh,
    mainWorker: duckdbWorkerEh,
  },
};

function normalizeArrowValue(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return value;
}

function tableToPlainRows<T extends Record<string, unknown>>(
  arrowTable: { toArray(): Array<{ toJSON(): Record<string, unknown> }> },
): T[] {
  return arrowTable.toArray().map((row) => {
    const raw = row.toJSON();
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(raw)) {
      out[key] = normalizeArrowValue(val);
    }
    return out as T;
  });
}

class DuckDbClient implements DuckDbQueryExecutor {
  private initPromise: Promise<InternalClientState> | null = null;
  private state: InternalClientState | null = null;
  private queryChain: Promise<unknown> = Promise.resolve();

  async init(parquetUrl: string = DEFAULT_PARQUET_URL): Promise<DuckDbBootTelemetry> {
    if (this.state) {
      return this.state.telemetry;
    }
    if (!this.initPromise) {
      this.initPromise = this.bootstrap(parquetUrl).catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    const initialized = await this.initPromise;
    return initialized.telemetry;
  }

  getBootTelemetry(): DuckDbBootTelemetry | null {
    return this.state?.telemetry ?? null;
  }

  async query<T extends Record<string, unknown>>(
    sql: string,
    options?: QueryOptions,
  ): Promise<TimedQueryResult<T[]>> {
    const client = this.state ?? (await this.ensureInitialized());
    const run = async (): Promise<TimedQueryResult<T[]>> => {
      if (options?.shouldRun && !options.shouldRun()) {
        throw new StaleQueryError();
      }
      const start = performance.now();
      const arrowTable = await client.conn.query(sql);
      const data = tableToPlainRows<T>(arrowTable);
      const latencyMs = performance.now() - start;
      return { data, latencyMs, sql };
    };

    const next = this.queryChain.then(run, run);
    this.queryChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async dispose(): Promise<void> {
    if (!this.state) return;
    const { conn, db, worker } = this.state;
    this.state = null;
    this.initPromise = null;
    await conn.close();
    await db.terminate();
    worker.terminate();
  }

  private async ensureInitialized(): Promise<InternalClientState> {
    if (this.state) return this.state;
    if (!this.initPromise) {
      this.initPromise = this.bootstrap(DEFAULT_PARQUET_URL).catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private async bootstrap(parquetUrl: string): Promise<InternalClientState> {
    const bootStart = performance.now();

    const bundle = await duckdb.selectBundle(LOCAL_BUNDLES);
    if (!bundle.mainWorker) {
      throw new Error('DuckDB-WASM bundle did not provide a mainWorker URL.');
    }

    const bundleVariant: 'eh' | 'mvp' =
      bundle.mainModule === duckdbWasmEh ? 'eh' : 'mvp';

    const worker = new Worker(bundle.mainWorker);
    const logger = new duckdb.VoidLogger();
    const db = new duckdb.AsyncDuckDB(logger, worker);
    let conn: duckdb.AsyncDuckDBConnection | null = null;

    try {
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker);

      const response = await fetch(parquetUrl);
      if (!response.ok) {
        throw new Error(
          `Failed to fetch Parquet dataset (${parquetUrl}): HTTP ${response.status}`,
        );
      }
      const buffer = new Uint8Array(await response.arrayBuffer());
      await db.registerFileBuffer(PARQUET_VIRTUAL_FILENAME, buffer);

      conn = await db.connect();

      const loadStart = performance.now();
      await conn.query(
        `CREATE OR REPLACE TABLE ${DRAM_TABLE_NAME} AS SELECT * FROM read_parquet('${PARQUET_VIRTUAL_FILENAME}')`,
      );
      const tableLoadLatencyMs = performance.now() - loadStart;
      const bootLatencyMs = performance.now() - bootStart;

      const initialized: InternalClientState = {
        db,
        conn,
        worker,
        telemetry: {
          bundleVariant,
          parquetBytes: buffer.byteLength,
          bootLatencyMs,
          tableLoadLatencyMs,
        },
      };
      this.state = initialized;
      return initialized;
    } catch (err) {
      await conn?.close().catch(() => {});
      await db.terminate().catch(() => {});
      worker.terminate();
      throw err;
    }
  }
}

export const duckdbClient = new DuckDbClient();
