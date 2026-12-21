declare module "virtual:iyowa-db" {
  import type { GeneratedTableMetadata } from "./generate.ts";

  /** 生成した data.sqlite.gz の URL */
  export const dbUrl: string;
  export const tableMetadata: GeneratedTableMetadata;
}
