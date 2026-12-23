/** The little of an SQL database the store needs, so tests can run it on Node's SQLite. */
export type Value = string | number | null;

export interface Tx {
    run(sql: string, params?: Value[]): Promise<void>;
    all<T>(sql: string, params?: Value[]): Promise<T[]>;
}

export interface Database extends Tx {
    transaction(work: (tx: Tx) => Promise<void>): Promise<void>;
    close(): Promise<void>;
}
