import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function listSqlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });

  return entries
    .filter(
      (entry) =>
        entry.isFile() && /^\d{3,}_[a-z0-9_]+\.sql$/i.test(entry.name),
    )
    .map((entry) => entry.name)
    .sort();
}

export async function readSqlFile(directory, filename) {
  return readFile(path.join(directory, filename), "utf8");
}

export function parseSqlStatements(sql) {
  const statements = [];
  let delimiter = ";";
  let buffer = "";

  for (const line of sql.split(/\r?\n/)) {
    const directive = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
    if (directive && buffer.trim() === "") {
      delimiter = directive[1];
      continue;
    }

    let offset = 0;
    while (offset < line.length) {
      const delimiterIndex = line.indexOf(delimiter, offset);
      if (delimiterIndex === -1) {
        buffer += `${line.slice(offset)}\n`;
        break;
      }

      buffer += line.slice(offset, delimiterIndex);
      const statement = buffer.trim();
      const executable = statement
        .replace(/--.*$/gm, "")
        .replace(/#.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .trim();

      if (executable !== "") {
        statements.push(statement);
      }

      buffer = "";
      offset = delimiterIndex + delimiter.length;
    }
  }

  const remainder = buffer.trim();
  const executableRemainder = remainder
    .replace(/--.*$/gm, "")
    .replace(/#.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim();

  if (executableRemainder !== "") {
    throw new Error("SQL file ends with an unterminated statement.");
  }

  return statements;
}
