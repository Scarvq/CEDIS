import { parse } from "csv-parse";
import type { Readable } from "node:stream";
import { openPromise, type Entry } from "yauzl";
import { validServiceDate } from "./schema.ts";

export type CsvRecord = Record<string, string>;

export async function openGtfsZip(path: string) {
  const zip = await openPromise(path, { lazyEntries: true, autoClose: false });
  const files = new Map<string, Entry>();
  try {
    let unpacked = 0;
    for await (const entry of zip.eachEntry()) {
      // Read root tables directly from the archive without extracting files to disk.
      if (!/^[a-z][a-z0-9_]*\.txt$/.test(entry.fileName)) continue;
      if (files.has(entry.fileName))
        throw new Error("Duplicate GTFS table " + entry.fileName);
      unpacked += entry.uncompressedSize;
      if (unpacked > 2 * 1024 ** 3)
        throw new Error("GTFS tables exceed the 2 GiB import limit");
      files.set(entry.fileName, entry);
    }
    return {
      has: (file: string) => files.has(file),
      async table(
        file: string,
        requiredColumns: readonly string[],
        consume: (row: Fields) => void,
        optional = false,
      ) {
        const entry = files.get(file);
        if (!entry) {
          if (optional) return 0;
          throw new Error("GTFS archive is missing " + file);
        }
        let count = 0;
        let input: Readable | undefined;
        const parser = parse({
          bom: true,
          skip_empty_lines: true,
          record_delimiter: ["\r\n", "\n"],
          max_record_size: 128 * 1024,
          info: true,
          columns: (columns: string[]) => {
            if (new Set(columns).size !== columns.length)
              throw new Error("duplicate column names");
            for (const column of requiredColumns) {
              if (!columns.includes(column))
                throw new Error("missing column " + column);
            }
            return columns;
          },
        });
        try {
          input = await zip.openReadStreamPromise(entry);
          input.on("error", (error) => parser.destroy(error));
          input.pipe(parser);
          for await (const { record, info } of parser as AsyncIterable<{
            record: CsvRecord;
            info: { lines: number };
          }>) {
            try {
              consume(new Fields(record));
            } catch (error) {
              throw new Error("line " + info.lines + ": " + errorText(error), {
                cause: error,
              });
            }
            count += 1;
          }
          if (!count && !optional) throw new Error("no records");
          return count;
        } catch (error) {
          throw new Error(file + ": " + errorText(error), { cause: error });
        } finally {
          input?.destroy();
          parser.destroy();
        }
      },
      close: () => zip.close(),
    };
  } catch (error) {
    zip.close();
    throw error;
  }
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export class Fields {
  readonly record: CsvRecord;
  constructor(record: CsvRecord) {
    this.record = record;
  }
  text(column: string) {
    const value = this.record[column];
    return value?.trim() ? value : null;
  }
  required(column: string) {
    const value = this.text(column);
    if (value === null) throw new Error(column + " is required");
    return value;
  }
  integer(column: string, maximum = Number.MAX_SAFE_INTEGER) {
    const raw = this.text(column);
    if (raw === null) return null;
    const value = Number(raw);
    if (
      !/^[0-9]+$/.test(raw) ||
      !Number.isSafeInteger(value) ||
      value > maximum
    ) {
      throw new Error(column + " must be an integer from 0 to " + maximum);
    }
    return value;
  }
  decimal(column: string, min: number, max: number) {
    const raw = this.text(column);
    if (raw === null) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(column + " must be a number from " + min + " to " + max);
    }
    return value;
  }
  date(column: string) {
    const value = this.required(column);
    if (!/^\d{8}$/.test(value)) throw new Error(column + " must be YYYYMMDD");
    const iso =
      value.slice(0, 4) + "-" + value.slice(4, 6) + "-" + value.slice(6);
    if (!validServiceDate(iso))
      throw new Error(column + " is not a valid date");
    return iso;
  }
  time(column: string) {
    const value = this.text(column);
    if (value === null) return null;
    const match = /^(\d{1,5}):([0-5]\d):([0-5]\d)$/.exec(value);
    if (!match)
      throw new Error(column + " must be a GTFS time (H:MM:SS or HH:MM:SS)");
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
}
