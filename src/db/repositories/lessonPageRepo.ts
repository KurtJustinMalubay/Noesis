import type Database from "@tauri-apps/plugin-sql";
import { getDb } from "../client";
import { buildMultiRowInsert } from "../batch";
import { serializeDbWrite } from "../writeQueue";
import type { LessonOutline, LessonPage } from "../../types/domain";

const LESSON_PAGE_COLUMNS = [
  "node_id",
  "page_index",
  "title",
  "markdown",
  "mermaid_diagram",
  "created_at",
];

/**
 * `nodes.lesson_markdown` stays the aggregate of every page so quizzes,
 * flashcards, tutor context, TTS, search, and backups keep working.
 */
async function refreshLessonAggregate(
  db: Database,
  nodeId: string
): Promise<{ lessonMarkdown: string | null; mermaidDiagram: string | null }> {
  const pages = await db.select<LessonPage[]>(
    "SELECT * FROM lesson_pages WHERE node_id = $1 ORDER BY page_index ASC",
    [nodeId]
  );
  const aggregate = pages
    .map((page) => page.markdown.trim())
    .filter(Boolean)
    .join("\n\n");
  const diagram =
    pages.find((page) => page.mermaid_diagram)?.mermaid_diagram ?? null;
  await db.execute(
    `UPDATE nodes
     SET lesson_markdown = $1,
         is_hydrated = $2,
         mermaid_diagram = $3,
         updated_at = $4
     WHERE id = $5`,
    [aggregate || null, pages.length > 0 ? 1 : 0, diagram, Date.now(), nodeId]
  );
  return { lessonMarkdown: aggregate || null, mermaidDiagram: diagram };
}

export async function listLessonPages(nodeId: string): Promise<LessonPage[]> {
  const db = await getDb();
  return db.select<LessonPage[]>(
    "SELECT * FROM lesson_pages WHERE node_id = $1 ORDER BY page_index ASC",
    [nodeId]
  );
}

export async function saveLessonPage(page: LessonPage): Promise<{
  lessonMarkdown: string | null;
  mermaidDiagram: string | null;
}> {
  const db = await getDb();
  return serializeDbWrite(async () => {
    await db.execute(
      `INSERT OR REPLACE INTO lesson_pages
         (node_id, page_index, title, markdown, mermaid_diagram, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        page.node_id,
        page.page_index,
        page.title,
        page.markdown,
        page.mermaid_diagram,
        page.created_at,
      ]
    );
    return refreshLessonAggregate(db, page.node_id);
  });
}

export async function replaceLessonPages(
  nodeId: string,
  pages: LessonPage[]
): Promise<{ lessonMarkdown: string | null; mermaidDiagram: string | null }> {
  const db = await getDb();
  return serializeDbWrite(async () => {
    await db.execute("DELETE FROM lesson_pages WHERE node_id = $1", [nodeId]);
    for (const batch of buildMultiRowInsert(
      "lesson_pages",
      LESSON_PAGE_COLUMNS,
      pages.map((page) => [
        page.node_id,
        page.page_index,
        page.title,
        page.markdown,
        page.mermaid_diagram,
        page.created_at,
      ]),
      "INSERT OR REPLACE"
    )) {
      await db.execute(batch.sql, batch.params);
    }
    return refreshLessonAggregate(db, nodeId);
  });
}

export async function deleteLessonPage(
  nodeId: string,
  pageIndex: number
): Promise<void> {
  const db = await getDb();
  await serializeDbWrite(async () => {
    await db.execute(
      "DELETE FROM lesson_pages WHERE node_id = $1 AND page_index = $2",
      [nodeId, pageIndex]
    );
    await refreshLessonAggregate(db, nodeId);
  });
}

export async function saveLessonOutline(
  nodeId: string,
  outline: LessonOutline | null
): Promise<void> {
  const db = await getDb();
  await serializeDbWrite(() =>
    db.execute(
      "UPDATE nodes SET lesson_outline_json = $1, updated_at = $2 WHERE id = $3",
      [outline ? JSON.stringify(outline) : null, Date.now(), nodeId]
    )
  );
}
