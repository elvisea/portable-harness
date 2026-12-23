// SQL destrutivo no guard: fail-closed, com exceção só para quem lê ou carrega o texto (#264).
const DESTRUCTIVE = /\b(drop\s+(database|schema|table)|truncate\s+table)\b/i;
/** Clientes de banco conhecidos: com um deles na linha, texto SQL em qualquer segmento (pipe, echo) executa. */
const SQL_CLIENT = /(^|[\s;&|(/"'])(psql|pgcli|mysql|mycli|mariadb|sqlite3|litecli|duckdb|sqlcmd|sqlplus|usql|pg_restore|clickhouse-client|cockroach)(\s|$|["'])|\bdb\s+execute\b/;
/** Comandos que só leem ou carregam o texto (busca, commit, corpo de PR, eco): SQL neles não executa sozinho. */
const SQL_TEXT_ONLY = new Set(["rg", "grep", "egrep", "fgrep", "ag", "ack", "git", "gh", "forge", "echo", "printf", "cat", "less", "head", "tail", "wc", "sed", "awk"]);

/**
 * SQL destrutivo (drop database|schema|table, truncate table) pede confirmação em qualquer comando, salvo nos que só
 * leem ou carregam o texto (`rg 'truncate table' docs`, mensagem de commit, corpo de PR) sem cliente de banco na linha.
 */
export function destructiveSql(bin, segment, line) {
  if (!DESTRUCTIVE.test(segment)) return false;
  return !(SQL_TEXT_ONLY.has(bin) && !SQL_CLIENT.test(line));
}

/** Linha inteira (com o texto de sh -c, pipe e segmentos que o laço pula) com cliente de banco e SQL destrutivo. */
export function destructiveSqlLine(line) {
  return SQL_CLIENT.test(line) && DESTRUCTIVE.test(line);
}
