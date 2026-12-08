import type {
  QuizDiagramEdge,
  QuizDiagramNode,
  QuizDiagramShape,
} from "./quizDiagramAnswer";

const NODE_SIZES: Record<QuizDiagramShape, [number, number]> = {
  state: [88, 88],
  process: [144, 68],
  decision: [112, 96],
  "tape-cell": [72, 64],
  document: [132, 84],
  database: [132, 84],
  cloud: [144, 96],
  text: [136, 48],
};

const DIAGRAM_SHAPES: QuizDiagramShape[] = [
  "state",
  "process",
  "decision",
  "tape-cell",
  "document",
  "database",
  "cloud",
  "text",
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getNodeStyle(node: QuizDiagramNode): string {
  const shape =
    node.data.shape === "state"
      ? node.data.isAccepting
        ? "doubleEllipse"
        : "ellipse"
      : node.data.shape === "decision"
        ? "rhombus"
        : node.data.shape === "database"
          ? "cylinder"
          : node.data.shape === "cloud"
            ? "cloud"
            : node.data.shape === "document"
              ? "mxgraph.flowchart.document"
              : node.data.shape === "text"
                ? "label"
                : "rectangle";
  const strokeColor = node.data.isStart ? "#16a34a" : "#6b7280";
  return [
    `shape=${shape}`,
    "whiteSpace=wrap",
    "html=1",
    "align=center",
    "verticalAlign=middle",
    "fillColor=#ffffff",
    `strokeColor=${strokeColor}`,
    `strokeWidth=${node.data.isStart ? 3 : 2}`,
    `noesisShape=${node.data.shape}`,
    `noesisStart=${node.data.isStart ? 1 : 0}`,
    `noesisAccepting=${node.data.isAccepting ? 1 : 0}`,
  ].join(";");
}

export function createDrawioXmlFromSemantics(
  nodes: readonly QuizDiagramNode[],
  edges: readonly QuizDiagramEdge[]
): string {
  const cells = nodes
    .map((node) => {
      const [width, height] = NODE_SIZES[node.data.shape];
      return `<mxCell id="${escapeXml(node.id)}" value="${escapeXml(node.data.label)}" style="${escapeXml(getNodeStyle(node))}" vertex="1" parent="1"><mxGeometry x="${node.position.x}" y="${node.position.y}" width="${width}" height="${height}" as="geometry"/></mxCell>`;
    })
    .concat(
      edges.map(
        (edge) =>
          `<mxCell id="${escapeXml(edge.id)}" value="${escapeXml(edge.label ?? "")}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;endArrow=block;" edge="1" parent="1" source="${escapeXml(edge.source)}" target="${escapeXml(edge.target)}"><mxGeometry relative="1" as="geometry"/></mxCell>`
      )
    )
    .join("");

  return `<mxGraphModel dx="1000" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`;
}

function parseShape(style: string): QuizDiagramShape {
  const styles = style.split(";");
  const savedShape = styles
    .find((entry) => entry.startsWith("noesisShape="))
    ?.slice("noesisShape=".length);
  if (DIAGRAM_SHAPES.includes(savedShape as QuizDiagramShape)) {
    return savedShape as QuizDiagramShape;
  }

  const shape = styles.find((entry) => entry.startsWith("shape="))?.slice(6) ??
    styles[0];
  if (shape === "ellipse" || shape === "doubleEllipse") return "state";
  if (shape === "rhombus") return "decision";
  if (shape === "cylinder") return "database";
  if (shape === "cloud") return "cloud";
  if (shape === "label" || shape === "text") return "text";
  if (shape === "mxgraph.flowchart.document") return "document";
  return "process";
}

function parseNumber(value: string | null): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const MAX_DRAWIO_XML_SIZE = 1_000_000;

function parseXmlDocument(xml: string): Document {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    throw new Error("Draw.io returned invalid diagram XML.");
  }
  return document;
}

async function inflateDrawioPayload(
  payload: string,
  format: "deflate-raw" | "deflate"
): Promise<string> {
  const base64 = payload
    .replace(/\s+/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const paddedBase64 = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(paddedBase64);
  const compressed = Uint8Array.from(binary, (character) =>
    character.charCodeAt(0)
  );
  const stream = new Blob([compressed]).stream().pipeThrough(
    new DecompressionStream(format)
  );
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let decoded = "";
  let decodedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    decodedBytes += value.byteLength;
    if (decodedBytes > MAX_DRAWIO_XML_SIZE) {
      await reader.cancel();
      throw new Error("The Draw.io diagram exceeds the 1 MB quiz answer limit.");
    }
    decoded += decoder.decode(value, { stream: true });
  }
  decoded += decoder.decode();

  if (decoded.startsWith("<")) return decoded;
  try {
    return decodeURIComponent(decoded);
  } catch {
    throw new Error("Draw.io returned an invalid compressed diagram.");
  }
}

async function decodeDrawioPayload(payload: string): Promise<string> {
  let lastError: unknown;
  for (const format of ["deflate-raw", "deflate"] as const) {
    try {
      return await inflateDrawioPayload(payload, format);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `Draw.io returned an unsupported compressed diagram: ${String(lastError)}`
  );
}

async function getDrawioModel(xml: string): Promise<Element> {
  if (xml.length > MAX_DRAWIO_XML_SIZE) {
    throw new Error("The Draw.io diagram exceeds the 1 MB quiz answer limit.");
  }
  const document = parseXmlDocument(xml);
  const root = document.documentElement;
  if (root.tagName === "mxGraphModel") return root;
  if (root.tagName !== "mxfile") {
    throw new Error("Draw.io returned an unsupported diagram format.");
  }

  const page = root.getElementsByTagName("diagram").item(0);
  if (!page) throw new Error("Draw.io returned a file with no diagram page.");
  const embeddedModel = Array.from(page.children).find(
    (child) => child.tagName === "mxGraphModel"
  );
  if (embeddedModel) return embeddedModel;

  const payload = page.textContent?.trim() ?? "";
  if (!payload) throw new Error("Draw.io returned an empty diagram page.");
  const modelXml = payload.startsWith("<")
    ? payload
    : await decodeDrawioPayload(payload);
  const modelRoot = parseXmlDocument(modelXml).documentElement;
  if (modelRoot.tagName !== "mxGraphModel") {
    throw new Error("Draw.io returned an unsupported diagram format.");
  }
  return modelRoot;
}

export async function getDrawioSemantics(xml: string): Promise<{
  nodes: QuizDiagramNode[];
  edges: QuizDiagramEdge[];
}> {
  const model = await getDrawioModel(xml);
  const cells = Array.from(model.getElementsByTagName("mxCell"));
  const nodeIds = new Set<string>();
  const nodes = cells.flatMap((cell) => {
    const id = cell.getAttribute("id");
    if (cell.getAttribute("vertex") !== "1" || !id) return [];
    const geometry = Array.from(cell.children).find(
      (child) => child.tagName === "mxGeometry"
    );
    if (!geometry) return [];

    nodeIds.add(id);
    const style = cell.getAttribute("style") ?? "";
    const shape = parseShape(style);
    const styles = style.split(";");
    const graphShape =
      styles.find((entry) => entry.startsWith("shape="))?.slice(6) ??
      styles[0];
    const styleValue = (key: string) =>
      styles.find((entry) => entry.startsWith(`${key}=`))?.slice(key.length + 1);
    return [
      {
        id,
        type: "quizDiagramNode" as const,
        position: {
          x: parseNumber(geometry.getAttribute("x")),
          y: parseNumber(geometry.getAttribute("y")),
        },
        data: {
          label: cell.getAttribute("value") ?? "",
          shape,
          isStart: styleValue("noesisStart") === "1",
          isAccepting:
            styleValue("noesisAccepting") === "1" ||
            (shape === "state" && graphShape === "doubleEllipse"),
        },
      },
    ];
  });
  const edges = cells.flatMap((cell) => {
    if (cell.getAttribute("edge") !== "1") return [];
    const id = cell.getAttribute("id");
    if (!id) return [];
    const sourceId = cell.getAttribute("source") ?? "";
    const targetId = cell.getAttribute("target") ?? "";
    const source = nodeIds.has(sourceId) ? sourceId : "";
    const target = nodeIds.has(targetId) ? targetId : "";
    return [
      {
        id,
        source,
        target,
        ...(cell.getAttribute("value")
          ? { label: cell.getAttribute("value") ?? "" }
          : {}),
      },
    ];
  });

  return { nodes, edges };
}
