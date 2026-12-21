import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { TableMetadata } from "./schema.ts";

export async function writeMetadata(
  metadataPath: string,
  enumTypes: Map<string, string[]>,
  metadataTables: Record<string, TableMetadata & { rowCount: number }>,
): Promise<void> {
  await mkdir(dirname(metadataPath), { recursive: true });
  await writeFile(
    metadataPath,
    JSON.stringify({ types: Object.fromEntries(enumTypes), tables: metadataTables }) + "\n",
  );
}
