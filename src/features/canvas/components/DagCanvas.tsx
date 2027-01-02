import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Archive,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Lock,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { SHELL_BREAKPOINT } from "../../../utils/platform";
import type {
  CanvasLayoutMode,
  GraphEdge,
  GraphNode,
  Workspace,
} from "../../../types/domain";
import { canReach } from "../../../engine/dagTopology";
import { DEFAULT_LAYOUT_CONFIG } from "../../../engine/sugiyamaLayout";
import type { UserPreferences } from "../../../ai/keyStore";
import { stripMathMarkup } from "../../../shared/ui/normalizeMathMarkdown";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { ArchivedConceptsDialog } from "../../../shared/layout/ArchivedConceptsDialog";
import { toUserErrorMessage } from "../../../utils/errors";
import {
  getMotionDuration,
  shouldReduceMotion,
} from "../../../utils/motionProfile";
import {
  CANVAS_MAX_SCALE,
  CANVAS_MIN_SCALE,
  getCanvasFitScale,
  getCanvasPinchCamera,
  getCanvasWheelScale,
  getCanvasZoomPan,
} from "../../../utils/canvasCamera";
import {
  CANVAS_GESTURE_MOVE_THRESHOLD,
  CANVAS_LONG_PRESS_MS,
  getCanvasGestureIntent,
  getCanvasHoldDecision,
  type CanvasGestureTarget,
} from "../../../utils/canvasGesture";
import { createPortal } from "react-dom";
import { usePopupLayer } from "../../../hooks/usePopupLayer";
import { ScreenSpacePopover } from "../../../shared/ui/ScreenSpacePopover";
import { getPopupRoot } from "../../../shared/ui/PopupRoot";

interface DagCanvasProps {
  nodeKind?: "concept" | "subject";
  showArchiveControls?: boolean;
  showHistoryControls?: boolean;
  isActive?: boolean;
  workspaceId: string | null;
  isNativeFullscreen: boolean;
  nodes: GraphNode[];
  edges: GraphEdge[];
  layoutMode: CanvasLayoutMode;
  selectedNodeId: string | null;
  renderSelectedNodeActions?: (node: GraphNode) => ReactNode;
  showDots: boolean;
  edgeRouting: UserPreferences["edgeRouting"];
  nodeDensity: UserPreferences["nodeDensity"];
  sectionLabels?: ReadonlyMap<number, string>;
  quizNodeIds: Set<string>;
  dueNodeIds?: ReadonlySet<string>;
  canUndo: boolean;
  canRedo: boolean;
  onSelectNode: (nodeId: string) => void;
  onDeselectNode?: () => void;
  onSetLayoutMode: (mode: CanvasLayoutMode) => Promise<void>;
  onMoveNode: (nodeId: string, x: number, y: number) => Promise<void>;
  onRealignGrid: () => Promise<void>;
  onAddNode: (input: {
    title: string;
    summary: string;
    x: number;
    y: number;
  }) => Promise<string>;
  existingWorkspaces?: Pick<Workspace, "id" | "title" | "root_domain">[];
  onAddExistingWorkspace?: (
    workspaceId: string,
    x: number,
    y: number
  ) => Promise<string>;
  onEditNode: (
    nodeId: string,
    title: string,
    summary: string
  ) => Promise<void>;
  onArchiveNode: (nodeId: string) => Promise<void>;
  onRestoreArchivedNode?: (
    workspaceId: string,
    nodeId: string
  ) => Promise<void>;
  onPermanentlyDeleteArchivedNode?: (
    workspaceId: string,
    nodeId: string
  ) => Promise<void>;
  onConnectNodes: (sourceId: string, targetId: string) => Promise<void>;
  onDisconnectNodes: (sourceId: string, targetId: string) => Promise<void>;
  onToast: (message: string | null) => void;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
}

interface NodeDragState {
  nodeId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  dragging: boolean;
}

interface ConnectionDragState {
  sourceId: string;
  pointerId: number;
  x: number;
  y: number;
  targetId: string | null;
  targetIsValid: boolean;
}

interface TouchGestureState {
  pointerId: number;
  pointerType: "mouse" | "touch" | "pen";
  startX: number;
  startY: number;
  startedAt: number;
  target: CanvasGestureTarget;
  node: GraphNode | null;
  holdTimer: number | null;
  panning: boolean;
  nodeDragging: boolean;
}

interface EditorState {
  mode: "add" | "edit";
  nodeId: string | null;
  left: number;
  top: number;
  worldX: number;
  worldY: number;
}

const EDGE_MIDPOINT_STAGGER = 12;
const NODE_DRAG_THRESHOLD = 5;
const INPUT_PORT_GRID_CELL_SIZE = 64;
const EMPTY_GRAPH_NODES: GraphNode[] = [];

function getEdgeKey(sourceId: string, targetId: string): string {
  return `${sourceId}\u0000${targetId}`;
}

function getGraphEdgePath(
  source: GraphNode,
  target: GraphNode,
  edgeIndex: number,
  nodeWidth: number,
  nodeHeight: number,
  edgeRouting: UserPreferences["edgeRouting"]
): string {
  const x1 = source.pos_x + nodeWidth / 2;
  const y1 = source.pos_y + nodeHeight + 4;
  const x2 = target.pos_x + nodeWidth / 2;
  const y2 = target.pos_y - 4;
  const controlGap = Math.max(28, (y2 - y1) / 2);
  const midY =
    y1 + (y2 - y1) / 2 + ((edgeIndex % 3) - 1) * EDGE_MIDPOINT_STAGGER;

  return edgeRouting === "orthogonal"
    ? `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`
    : `M ${x1} ${y1} C ${x1} ${y1 + controlGap}, ${x2} ${y2 - controlGap}, ${x2} ${y2}`;
}

function readDisplayedCamera(
  element: HTMLElement | null,
  fallback: { pan: { x: number; y: number }; scale: number }
): { pan: { x: number; y: number }; scale: number } {
  if (!element) return fallback;
  const transform = window.getComputedStyle(element).transform;
  const values = transform.match(/matrix(?:3d)?\(([^)]+)\)/)?.[1]
    .split(",")
    .map(Number);
  if (!values || values.some((value) => !Number.isFinite(value))) {
    return fallback;
  }

  if (values.length === 16) {
    const scale = Math.hypot(values[0], values[1]);
    return scale > 0
      ? { pan: { x: values[12], y: values[13] }, scale }
      : fallback;
  }
  if (values.length === 6) {
    const scale = Math.hypot(values[0], values[1]);
    return scale > 0
      ? { pan: { x: values[4], y: values[5] }, scale }
      : fallback;
  }
  return fallback;
}

export function DagCanvas({
  nodeKind = "concept",
  showArchiveControls = true,
  showHistoryControls = true,
  isActive = true,
  workspaceId,
  isNativeFullscreen,
  nodes,
  edges,
  layoutMode,
  selectedNodeId,
  renderSelectedNodeActions,
  showDots,
  edgeRouting,
  nodeDensity,
  sectionLabels,
  quizNodeIds,
  dueNodeIds,
  canUndo,
  canRedo,
  onSelectNode,
  onDeselectNode,
  onSetLayoutMode,
  onMoveNode,
  onRealignGrid,
  onAddNode,
  existingWorkspaces = [],
  onAddExistingWorkspace,
  onEditNode,
  onArchiveNode,
  onRestoreArchivedNode,
  onPermanentlyDeleteArchivedNode,
  onConnectNodes,
  onDisconnectNodes,
  onToast,
  onUndo,
  onRedo,
}: DagCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphTrackRef = useRef<HTMLDivElement>(null);
  const dotGridRef = useRef<HTMLDivElement>(null);
  const containerRectRef = useRef<DOMRect | null>(null);
  const showDotsRef = useRef(showDots);
  showDotsRef.current = showDots;
  const nodeElementsRef = useRef(new Map<string, HTMLDivElement>());
  const edgeGroupElementsRef = useRef(new Map<string, SVGGElement>());
  const connectionPathRef = useRef<SVGPathElement>(null);
  const connectionFrameRef = useRef<number | null>(null);
  const cameraMotionActiveRef = useRef(false);
  const pointerDownClientRef = useRef<{ x: number; y: number; isBackground: boolean } | null>(null);
  const [pan, setPan] = useState({ x: 450, y: 80 });
  const [scale, setScale] = useState(1);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [cameraDuration, setCameraDuration] = useState<number | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionDragState | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<{
    sourceId: string;
    targetId: string;
  } | null>(null);
  const [openMenuNodeId, setOpenMenuNodeId] = useState<string | null>(null);
  const [confirmDeleteNode, setConfirmDeleteNode] = useState<GraphNode | null>(
    null
  );
  const [showArchivedConcepts, setShowArchivedConcepts] = useState(false);
  const [isToolbarExpanded, setIsToolbarExpanded] = useState(true);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorTitle, setEditorTitle] = useState("");
  const [editorSummary, setEditorSummary] = useState("");
  const [isAddingExistingWorkspace, setIsAddingExistingWorkspace] =
    useState(false);
  const [existingWorkspaceId, setExistingWorkspaceId] = useState("");
  const [isSavingEditor, setIsSavingEditor] = useState(false);
  const [isAnimatingLayout, setIsAnimatingLayout] = useState(false);
  const [invalidTargetId, setInvalidTargetId] = useState<string | null>(null);
  const dragOrigin = useRef({ x: 0, y: 0 });
  const panRef = useRef(pan);
  const scaleRef = useRef(scale);
  const cameraTimer = useRef<number | null>(null);
  const cameraCommitTimer = useRef<number | null>(null);
  const cameraFrame = useRef<number | null>(null);
  const nodeDragFrameRef = useRef<number | null>(null);
  const canvasSizeTimerRef = useRef<number | null>(null);
  const latestCanvasSizeRef = useRef({ width: 0, height: 0 });
  const hasCanvasSizeRef = useRef(false);
  const pendingCamera = useRef<{
    pan: { x: number; y: number };
    scale: number;
  } | null>(null);
  const layoutTimer = useRef<number | null>(null);
  const invalidTargetTimer = useRef<number | null>(null);
  const nodeDragRef = useRef<NodeDragState | null>(null);
  const connectionRef = useRef<ConnectionDragState | null>(null);
  const suppressClickNodeId = useRef<string | null>(null);
  const activeTouchPointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const pinchRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    scale: number;
    pan: { x: number; y: number };
  } | null>(null);
  const touchGestureRef = useRef<TouchGestureState | null>(null);
  const previousFullscreenRef = useRef(isNativeFullscreen);

  const entityLabel = nodeKind === "subject" ? "subject" : "concept";
  const entityPlural = nodeKind === "subject" ? "subjects" : "concepts";
  const addEntityLabel = nodeKind === "subject" ? "Add subject" : "Add concept";
  const editEntityLabel = nodeKind === "subject" ? "Edit subject" : "Edit concept";
  const showEntityActionsLabel =
    nodeKind === "subject" ? "Show subject actions" : "Show concept actions";
  const hasDesktopMoreItems = layoutMode === "free" || showArchiveControls;

  useEffect(() => {
    const mobileViewport = window.matchMedia(
      `(max-width: ${SHELL_BREAKPOINT - 0.02}px)`
    );
    const keepToolbarExpanded = () => {
      if (mobileViewport.matches) {
        setIsToolbarExpanded(true);
        setIsMoreMenuOpen(false);
      }
    };

    keepToolbarExpanded();
    mobileViewport.addEventListener("change", keepToolbarExpanded);
    return () =>
      mobileViewport.removeEventListener("change", keepToolbarExpanded);
  }, []);

  const { nodeWidth, nodeHeight, verticalGap } = DEFAULT_LAYOUT_CONFIG;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      containerRectRef.current = container.getBoundingClientRect();
      const nextSize = {
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      };
      latestCanvasSizeRef.current = nextSize;
      if (!hasCanvasSizeRef.current) {
        hasCanvasSizeRef.current = true;
        setCanvasSize(nextSize);
        return;
      }
      if (canvasSizeTimerRef.current !== null) {
        window.clearTimeout(canvasSizeTimerRef.current);
      }
      canvasSizeTimerRef.current = window.setTimeout(() => {
        canvasSizeTimerRef.current = null;
        setCanvasSize(latestCanvasSizeRef.current);
      }, 100);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isActive || !selectedEdge) return;

    const dismissDisconnectAction = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-disconnect-action]")
      ) {
        return;
      }
      setSelectedEdge(null);
    };

    document.addEventListener("pointerdown", dismissDisconnectAction, true);
    return () =>
      document.removeEventListener("pointerdown", dismissDisconnectAction, true);
  }, [isActive, selectedEdge]);

  const updateDotGridCamera = (
    nextPan: { x: number; y: number },
    nextScale: number
  ) => {
    const dotGrid = dotGridRef.current;
    if (!dotGrid || !showDotsRef.current) return;
    const gridSize = 24 * nextScale;
    const offset = (value: number) =>
      ((value % gridSize) + gridSize) % gridSize;
    const backgroundSize = `${gridSize}px ${gridSize}px`;
    const transform = `translate3d(${offset(nextPan.x)}px, ${offset(nextPan.y)}px, 0)`;
    if (dotGrid.style.backgroundSize !== backgroundSize) {
      dotGrid.style.backgroundSize = backgroundSize;
    }
    if (dotGrid.style.transform !== transform) {
      dotGrid.style.transform = transform;
    }
  };
  const applyCameraToDom = (
    nextPan: { x: number; y: number },
    nextScale: number
  ) => {
    const graphTrack = graphTrackRef.current;
    const transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextScale})`;
    if (graphTrack && graphTrack.style.transform !== transform) {
      graphTrack.style.transform = transform;
    }
  };
  const setCameraMotionActive = (active: boolean) => {
    cameraMotionActiveRef.current = active;
    if (graphTrackRef.current) {
      graphTrackRef.current.style.willChange = active ? "transform" : "auto";
    }
    if (dotGridRef.current) {
      dotGridRef.current.style.opacity =
        active || !showDotsRef.current ? "0" : "1";
    }
  };
  const flushCameraFrame = () => {
    if (cameraFrame.current !== null) {
      window.cancelAnimationFrame(cameraFrame.current);
      cameraFrame.current = null;
    }
    const nextCamera = pendingCamera.current;
    pendingCamera.current = null;
    if (nextCamera) {
      applyCameraToDom(nextCamera.pan, nextCamera.scale);
    }
  };
  const queueCameraDomUpdate = (
    nextPan: { x: number; y: number },
    nextScale: number
  ) => {
    pendingCamera.current = { pan: nextPan, scale: nextScale };
    if (cameraFrame.current !== null) return;
    cameraFrame.current = window.requestAnimationFrame(() => {
      cameraFrame.current = null;
      const nextCamera = pendingCamera.current;
      pendingCamera.current = null;
      if (nextCamera) {
        applyCameraToDom(nextCamera.pan, nextCamera.scale);
      }
    });
  };
  const finishCameraMotion = () => {
    flushCameraFrame();
    applyCameraToDom(panRef.current, scaleRef.current);
    updateDotGridCamera(panRef.current, scaleRef.current);
    setCameraMotionActive(false);
  };
  const scheduleCameraStateCommit = () => {
    if (cameraCommitTimer.current !== null) {
      window.clearTimeout(cameraCommitTimer.current);
    }
    cameraCommitTimer.current = window.setTimeout(() => {
      cameraCommitTimer.current = null;
      setPan(panRef.current);
      setScale(scaleRef.current);
      finishCameraMotion();
    }, 120);
  };
  const commitCameraState = () => {
    if (cameraCommitTimer.current !== null) {
      window.clearTimeout(cameraCommitTimer.current);
      cameraCommitTimer.current = null;
    }
    flushCameraFrame();
    setPan(panRef.current);
    setScale(scaleRef.current);
  };
  const displayNodes = useMemo(
    () => (isActive ? nodes : EMPTY_GRAPH_NODES),
    [isActive, nodes]
  );
  const layoutKey = useMemo(
    () =>
      isActive
        ? nodes.map((node) => `${node.id}:${node.pos_x}:${node.pos_y}`).join(":")
        : "",
    [isActive, nodes]
  );
  const lastViewRef = useRef<{
    workspaceId: string | null;
    layoutKey: string;
    layoutMode: CanvasLayoutMode | null;
  }>({ workspaceId: null, layoutKey: "", layoutMode: null });
  const graphIndexes = useMemo(() => {
    const nodeMap = new Map(displayNodes.map((node) => [node.id, node]));
    const parents = new Map<string, string[]>();
    const children = new Map<string, string[]>();
    const prerequisiteCounts = new Map<string, number>();
    const connectionsByNode = new Map<string, GraphEdge[]>();
    const edgeIndicesByNode = new Map<string, number[]>();
    const edgeKeys = new Set<string>();
    const inputPortGrid = new Map<string, GraphNode[]>();
    const layerSet = new Set<number>();
    let minX = displayNodes.length ? Number.POSITIVE_INFINITY : 0;
    let minY = displayNodes.length ? Number.POSITIVE_INFINITY : 0;
    let maxX = displayNodes.length ? Number.NEGATIVE_INFINITY : 0;
    let maxY = displayNodes.length ? Number.NEGATIVE_INFINITY : 0;

    for (const node of displayNodes) {
      parents.set(node.id, []);
      children.set(node.id, []);
      layerSet.add(node.layer_index);
      minX = Math.min(minX, node.pos_x);
      minY = Math.min(minY, node.pos_y);
      maxX = Math.max(maxX, node.pos_x + nodeWidth);
      maxY = Math.max(maxY, node.pos_y + nodeHeight);
      const portCellX = Math.floor(
        (node.pos_x + nodeWidth / 2) / INPUT_PORT_GRID_CELL_SIZE
      );
      const portCellY = Math.floor(node.pos_y / INPUT_PORT_GRID_CELL_SIZE);
      const cellKey = `${portCellX}:${portCellY}`;
      const cell = inputPortGrid.get(cellKey);
      if (cell) cell.push(node);
      else inputPortGrid.set(cellKey, [node]);
    }
    if (isActive) {
      edges.forEach((edge, edgeIndex) => {
        const connections = (nodeId: string) => {
          let items = connectionsByNode.get(nodeId);
          if (!items) {
            items = [];
            connectionsByNode.set(nodeId, items);
          }
          items.push(edge);
        };
        const indices = (nodeId: string) => {
          let items = edgeIndicesByNode.get(nodeId);
          if (!items) {
            items = [];
            edgeIndicesByNode.set(nodeId, items);
          }
          items.push(edgeIndex);
        };
        connections(edge.source_id);
        connections(edge.target_id);
        indices(edge.source_id);
        indices(edge.target_id);
        edgeKeys.add(getEdgeKey(edge.source_id, edge.target_id));
        parents.get(edge.target_id)?.push(edge.source_id);
        children.get(edge.source_id)?.push(edge.target_id);
        prerequisiteCounts.set(
          edge.target_id,
          (prerequisiteCounts.get(edge.target_id) ?? 0) + 1
        );
      });
    }

    return {
      nodeMap,
      parents,
      children,
      prerequisiteCounts,
      connectionsByNode,
      edgeIndicesByNode,
      edgeKeys,
      inputPortGrid,
      layerIndices: Array.from(layerSet).sort((a, b) => a - b),
      minX,
      minY,
      maxX,
      maxY,
    };
  }, [displayNodes, edges, isActive, nodeWidth, nodeHeight]);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const getNodeScreenRect = useCallback(
    (nodeId: string) => {
      const node = graphIndexes.nodeMap.get(nodeId);
      const container = containerRef.current;
      if (!node || !container) return null;
      const rect = container.getBoundingClientRect();
      const left = rect.left + pan.x + node.pos_x * scale;
      const top = rect.top + pan.y + node.pos_y * scale;
      return {
        left,
        top,
        right: left + nodeWidth * scale,
        bottom: top + nodeHeight * scale,
        width: nodeWidth * scale,
        height: nodeHeight * scale,
      };
    },
    [graphIndexes, pan.x, pan.y, scale, nodeWidth, nodeHeight]
  );

  const menuNode = openMenuNodeId
    ? graphIndexes.nodeMap.get(openMenuNodeId) ?? null
    : null;
  const selectedPopupNode =
    !selectedEdge && selectedNodeId && renderSelectedNodeActions
      ? graphIndexes.nodeMap.get(selectedNodeId) ?? null
      : null;

  const closeNodeMenu = useCallback(() => setOpenMenuNodeId(null), []);
  const closeMoreMenu = useCallback(() => setIsMoreMenuOpen(false), []);
  const closeSelectedNodePopup = useCallback(() => {
    onDeselectNode?.();
  }, [onDeselectNode]);

  const nodeMenuLayer = usePopupLayer(Boolean(menuNode), closeNodeMenu);
  const moreMenuLayer = usePopupLayer(isMoreMenuOpen, closeMoreMenu);
  const selectedNodeLayer = usePopupLayer(Boolean(selectedPopupNode), closeSelectedNodePopup);

  useEffect(() => {
    if (openMenuNodeId && !menuNode) setOpenMenuNodeId(null);
  }, [openMenuNodeId, menuNode]);

  const minimap = useMemo(() => {
    if (!displayNodes.length || !canvasSize.width || !canvasSize.height) {
      return null;
    }

    const width = 156;
    const height = 88;
    const padding = 8;
    const graphWidth = Math.max(1, graphIndexes.maxX - graphIndexes.minX);
    const graphHeight = Math.max(1, graphIndexes.maxY - graphIndexes.minY);
    const mapScale = Math.min(
      (width - padding * 2) / graphWidth,
      (height - padding * 2) / graphHeight
    );
    const contentWidth = graphWidth * mapScale;
    const contentHeight = graphHeight * mapScale;
    const offsetX = (width - contentWidth) / 2;
    const offsetY = (height - contentHeight) / 2;
    const mapX = (x: number) => offsetX + (x - graphIndexes.minX) * mapScale;
    const mapY = (y: number) => offsetY + (y - graphIndexes.minY) * mapScale;
    const worldLeft = -pan.x / scale;
    const worldTop = -pan.y / scale;
    const viewLeft = mapX(worldLeft);
    const viewTop = mapY(worldTop);
    const viewRight = mapX(worldLeft + canvasSize.width / scale);
    const viewBottom = mapY(worldTop + canvasSize.height / scale);
    const clamp = (value: number, min: number, max: number) =>
      Math.max(min, Math.min(max, value));
    const bounds = {
      left: clamp(Math.min(viewLeft, viewRight), offsetX, offsetX + contentWidth),
      top: clamp(Math.min(viewTop, viewBottom), offsetY, offsetY + contentHeight),
      right: clamp(Math.max(viewLeft, viewRight), offsetX, offsetX + contentWidth),
      bottom: clamp(Math.max(viewTop, viewBottom), offsetY, offsetY + contentHeight),
    };
    const centerScreenX =
      ((graphIndexes.minX + graphIndexes.maxX) / 2) * scale + pan.x;
    const centerScreenY =
      ((graphIndexes.minY + graphIndexes.maxY) / 2) * scale + pan.y;
    const direction =
      (Math.atan2(
        centerScreenY - canvasSize.height / 2,
        centerScreenX - canvasSize.width / 2
      ) *
        180) /
        Math.PI +
      90;
    const hasVisibleNodes = displayNodes.some((node) => {
      const left = node.pos_x * scale + pan.x;
      const top = node.pos_y * scale + pan.y;
      const right = left + nodeWidth * scale;
      const bottom = top + nodeHeight * scale;
      return (
        right > 0 &&
        left < canvasSize.width &&
        bottom > 0 &&
        top < canvasSize.height
      );
    });

    return {
      width,
      height,
      offsetX,
      offsetY,
      mapScale,
      mapX,
      mapY,
      bounds,
      direction,
      hasVisibleNodes,
    };
  }, [
    canvasSize.height,
    canvasSize.width,
    displayNodes.length,
    graphIndexes.maxX,
    graphIndexes.maxY,
    graphIndexes.minX,
    graphIndexes.minY,
    nodeHeight,
    nodeWidth,
    pan.x,
    pan.y,
    scale,
  ]);
  const focusNodeId = selectedEdge ? null : hoveredNodeId ?? selectedNodeId;
  const { ancestors, lineageIds } = useMemo(() => {
    const ancestors = new Set<string>();
    const descendants = new Set<string>();
    const lineageIds = new Set<string>();
    if (!focusNodeId) return { ancestors, descendants, lineageIds };

    const collect = (
      start: string,
      adjacency: Map<string, string[]>,
      found: Set<string>
    ) => {
      const queue = [...(adjacency.get(start) ?? [])];
      for (let head = 0; head < queue.length; head++) {
        const id = queue[head];
        if (found.has(id)) continue;
        found.add(id);
        for (const adjacentId of adjacency.get(id) ?? []) {
          queue.push(adjacentId);
        }
      }
    };
    collect(focusNodeId, graphIndexes.parents, ancestors);
    collect(focusNodeId, graphIndexes.children, descendants);
    lineageIds.add(focusNodeId);
    for (const id of ancestors) lineageIds.add(id);
    for (const id of descendants) lineageIds.add(id);
    return { ancestors, descendants, lineageIds };
  }, [focusNodeId, graphIndexes]);
  const validTargetIds = useMemo(() => {
    if (!isActive) return new Set<string>();
    const sourceId = connection?.sourceId;
    if (!sourceId) return new Set<string>();
    const parents = new Map<string, string[]>();
    for (const edge of edges) {
      let incoming = parents.get(edge.target_id);
      if (!incoming) {
        incoming = [];
        parents.set(edge.target_id, incoming);
      }
      incoming.push(edge.source_id);
    }
    const nodesThatReachSource = new Set<string>([sourceId]);
    const stack = [sourceId];
    while (stack.length > 0) {
      for (const parent of parents.get(stack.pop()!) ?? []) {
        if (nodesThatReachSource.has(parent)) continue;
        nodesThatReachSource.add(parent);
        stack.push(parent);
      }
    }
    return new Set(
      displayNodes
        .filter(
          (node) =>
            node.id !== sourceId &&
            !nodesThatReachSource.has(node.id) &&
            !graphIndexes.edgeKeys.has(getEdgeKey(sourceId, node.id))
        )
        .map((node) => node.id)
    );
  }, [connection?.sourceId, displayNodes, edges, graphIndexes.edgeKeys, isActive]);

  const drawConnectionPath = (current: ConnectionDragState) => {
    const source = graphIndexes.nodeMap.get(current.sourceId);
    if (!source || !connectionPathRef.current) return;
    const x1 = source.pos_x + nodeWidth / 2;
    const y1 = source.pos_y + nodeHeight + 4;
    connectionPathRef.current.setAttribute(
      "d",
      `M ${x1} ${y1} C ${x1} ${y1 + 36}, ${current.x} ${current.y - 36}, ${current.x} ${current.y}`
    );
    connectionPathRef.current.setAttribute(
      "stroke",
      current.targetId && !current.targetIsValid
        ? "var(--color-danger)"
        : "var(--color-accent)"
    );
  };

  const showError = (error: unknown) => {
    onToast(toUserErrorMessage(error, "Could not complete the canvas action."));
  };

  const runCanvasAction = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      showError(error);
    }
  };

  const deleteNode = async (node: GraphNode) => {
    await onArchiveNode(node.id);
    setOpenMenuNodeId(null);
  };

  const animateCamera = (duration: number) => {
    if (cameraTimer.current !== null) {
      const displayed = readDisplayedCamera(graphTrackRef.current, {
        pan: panRef.current,
        scale: scaleRef.current,
      });
      panRef.current = displayed.pan;
      scaleRef.current = displayed.scale;
      setPan(displayed.pan);
      setScale(displayed.scale);
      window.clearTimeout(cameraTimer.current);
    }
    const motionDuration = shouldReduceMotion()
      ? 0
      : getMotionDuration(duration);
    setCameraMotionActive(true);
    setCameraDuration(motionDuration);
    cameraTimer.current = window.setTimeout(() => {
      setCameraDuration(null);
      cameraTimer.current = null;
      finishCameraMotion();
    }, motionDuration);
  };

  const stopCameraAnimation = () => {
    if (cameraTimer.current !== null) {
      const displayed = readDisplayedCamera(graphTrackRef.current, {
        pan: panRef.current,
        scale: scaleRef.current,
      });
      panRef.current = displayed.pan;
      scaleRef.current = displayed.scale;
      flushCameraFrame();
      window.clearTimeout(cameraTimer.current);
      cameraTimer.current = null;
      setPan(displayed.pan);
      setScale(displayed.scale);
    }
    if (cameraCommitTimer.current !== null) {
      window.clearTimeout(cameraCommitTimer.current);
      cameraCommitTimer.current = null;
    }
    setCameraDuration(null);
    finishCameraMotion();
  };

  const fitGraph = () => {
    if (!isActive) return;
    animateCamera(300);
    const rect =
      containerRectRef.current ??
      containerRef.current?.getBoundingClientRect() ??
      null;
    if (rect) containerRectRef.current = rect;
    const width = rect?.width ?? 900;
    const height = rect?.height ?? 650;
    if (nodes.length === 0) {
      const nextPan = { x: Math.round(width / 2), y: 72 };
      panRef.current = nextPan;
      scaleRef.current = 1;
      setPan(nextPan);
      setScale(1);
      return;
    }
    const graphWidth = graphIndexes.maxX - graphIndexes.minX;
    const graphHeight = graphIndexes.maxY - graphIndexes.minY;
    const boundedScale = getCanvasFitScale(
      width,
      height,
      graphWidth,
      graphHeight
    );
    const topOffset = width < SHELL_BREAKPOINT ? 28 : 96;
    const nextPan = {
      x:
        (width - graphWidth * boundedScale) / 2 -
        graphIndexes.minX * boundedScale,
      y: topOffset - graphIndexes.minY * boundedScale,
    };
    panRef.current = nextPan;
    scaleRef.current = boundedScale;
    setScale(boundedScale);
    setPan(nextPan);
  };

  useEffect(() => {
    if (!isActive) return;
    const shouldFit =
      lastViewRef.current.workspaceId !== workspaceId ||
      lastViewRef.current.layoutMode === null ||
      lastViewRef.current.layoutMode !== layoutMode ||
      (layoutMode === "auto" &&
        lastViewRef.current.layoutKey !== layoutKey);
    lastViewRef.current = { workspaceId, layoutKey, layoutMode };
    if (shouldFit) fitGraph();
  }, [isActive, layoutKey, layoutMode, workspaceId]);

  useEffect(() => {
    if (previousFullscreenRef.current === isNativeFullscreen) return;
    previousFullscreenRef.current = isNativeFullscreen;
    if (!isActive) return;
    const frame = window.requestAnimationFrame(fitGraph);
    return () => window.cancelAnimationFrame(frame);
  }, [isActive, isNativeFullscreen]);

  useEffect(() => {
    if (isActive) return;
    stopCameraAnimation();
    commitCameraState();
    if (nodeDragFrameRef.current !== null) {
      window.cancelAnimationFrame(nodeDragFrameRef.current);
      nodeDragFrameRef.current = null;
    }
    if (connectionFrameRef.current !== null) {
      window.cancelAnimationFrame(connectionFrameRef.current);
      connectionFrameRef.current = null;
    }
    activeTouchPointersRef.current.clear();
    pinchRef.current = null;
    nodeDragRef.current = null;
    if (touchGestureRef.current?.holdTimer != null) {
      window.clearTimeout(touchGestureRef.current.holdTimer);
    }
    touchGestureRef.current = null;
    connectionRef.current = null;
    setConnection(null);
    setIsDragging(false);
  }, [isActive]);

  useEffect(() => {
    setShowArchivedConcepts(false);
  }, [workspaceId]);

  useEffect(
    () => () => {
      if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
      if (cameraCommitTimer.current !== null) {
        window.clearTimeout(cameraCommitTimer.current);
      }
      if (cameraFrame.current !== null) {
        window.cancelAnimationFrame(cameraFrame.current);
      }
      if (connectionFrameRef.current !== null) {
        window.cancelAnimationFrame(connectionFrameRef.current);
      }
      if (nodeDragFrameRef.current !== null) {
        window.cancelAnimationFrame(nodeDragFrameRef.current);
      }
      if (canvasSizeTimerRef.current !== null) {
        window.clearTimeout(canvasSizeTimerRef.current);
      }
      if (layoutTimer.current !== null) window.clearTimeout(layoutTimer.current);
      if (invalidTargetTimer.current !== null) {
        window.clearTimeout(invalidTargetTimer.current);
      }
    },
    []
  );

  const classifyTouchTarget = (
    target: EventTarget | null
  ): { target: CanvasGestureTarget; node: GraphNode | null } => {
    if (!(target instanceof Element)) {
      return { target: "background", node: null };
    }
    if (
      target.closest(
        "[data-canvas-popover], [data-canvas-toolbar], input, textarea, select, [contenteditable='true']"
      )
    ) {
      return { target: "control", node: null };
    }
    if (target.closest(".canvas-connection-port, [data-node-menu-trigger]")) {
      return { target: "control", node: null };
    }
    const nodeElement = target.closest("[data-dag-node]");
    if (nodeElement) {
      const nodeId = nodeElement.getAttribute("data-dag-node-id");
      return {
        target: "node",
        node: nodeId ? (graphIndexes.nodeMap.get(nodeId) ?? null) : null,
      };
    }
    if (target.closest("[data-dag-edge]")) {
      return { target: "edge", node: null };
    }
    if (target.closest("button, a, [role='button']")) {
      return { target: "control", node: null };
    }
    return { target: "background", node: null };
  };

  const clearTouchGesture = () => {
    const gesture = touchGestureRef.current;
    if (gesture?.holdTimer != null) window.clearTimeout(gesture.holdTimer);
    touchGestureRef.current = null;
  };

  const beginTouchNodeDrag = (pointerId: number) => {
    const gesture = touchGestureRef.current;
    if (
      !gesture ||
      gesture.pointerId !== pointerId ||
      gesture.panning ||
      gesture.nodeDragging
    ) {
      return;
    }
    const node = gesture.node;
    if (!node) return;
    const decision = getCanvasHoldDecision({
      pointerType: gesture.pointerType,
      target: gesture.target,
      layoutMode,
      movedDistance: 0,
      holdElapsedMs: performance.now() - gesture.startedAt,
      isPinching: false,
    });
    if (decision !== "node-drag") return;
    gesture.holdTimer = null;
    gesture.nodeDragging = true;
    suppressClickNodeId.current = node.id;
    nodeDragRef.current = {
      nodeId: node.id,
      pointerId,
      startClientX: gesture.startX,
      startClientY: gesture.startY,
      startX: node.pos_x,
      startY: node.pos_y,
      x: node.pos_x,
      y: node.pos_y,
      dragging: true,
    };
    const nodeButton =
      nodeElementsRef.current
        .get(node.id)
        ?.querySelector<HTMLButtonElement>("button") ?? null;
    try {
      nodeButton?.setPointerCapture(pointerId);
    } catch {
      // The pointer may already be gone; cleanup still runs on pointerup.
    }
    navigator.vibrate?.(10);
  };

  const startPan = (e: React.PointerEvent) => {
    stopCameraAnimation();
    containerRectRef.current =
      containerRef.current?.getBoundingClientRect() ??
      containerRectRef.current;
    setCameraMotionActive(true);
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOrigin.current = {
      x: e.clientX - panRef.current.x,
      y: e.clientY - panRef.current.y,
    };
  };

  const handlePointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    containerRectRef.current =
      containerRef.current?.getBoundingClientRect() ??
      containerRectRef.current;
    if (e.pointerType === "touch") {
      if (pinchRef.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      activeTouchPointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (activeTouchPointersRef.current.size === 2) {
        const points = Array.from(activeTouchPointersRef.current.values());
        const rect =
          containerRectRef.current ??
          containerRef.current?.getBoundingClientRect() ??
          null;
        if (rect) containerRectRef.current = rect;
        const midX = (points[0].x + points[1].x) / 2 - (rect?.left ?? 0);
        const midY = (points[0].y + points[1].y) / 2 - (rect?.top ?? 0);
        const distance = Math.max(
          1,
          Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
        );
        nodeDragRef.current = null;
        pointerDownClientRef.current = null;
        clearTouchGesture();
        stopCameraAnimation();
        setCameraMotionActive(true);
        setIsDragging(false);
        pinchRef.current = {
          distance,
          midX,
          midY,
          scale: scaleRef.current,
          pan: { ...panRef.current },
        };
        for (const pointerId of activeTouchPointersRef.current.keys()) {
          e.currentTarget.setPointerCapture(pointerId);
        }
        e.preventDefault();
        e.stopPropagation();
      } else if (activeTouchPointersRef.current.size === 1) {
        const classified = classifyTouchTarget(e.target);
        const intent = getCanvasGestureIntent({
          pointerType: "touch",
          target: classified.target,
          layoutMode,
          button: e.button,
          activeTouchCount: activeTouchPointersRef.current.size,
        });
        if (intent !== "none") {
          const gesture: TouchGestureState = {
            pointerId: e.pointerId,
            pointerType: e.pointerType as "mouse" | "touch" | "pen",
            startX: e.clientX,
            startY: e.clientY,
            startedAt: performance.now(),
            target: classified.target,
            node: classified.node,
            holdTimer: null,
            panning: false,
            nodeDragging: false,
          };
          touchGestureRef.current = gesture;
          pointerDownClientRef.current =
            classified.target === "background"
              ? { x: e.clientX, y: e.clientY, isBackground: true }
              : null;
          if (
            classified.target === "node" &&
            classified.node &&
            layoutMode === "free"
          ) {
            gesture.holdTimer = window.setTimeout(
              () => beginTouchNodeDrag(e.pointerId),
              CANVAS_LONG_PRESS_MS
            );
          }
        }
      }
      return;
    }

    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    startPan(e);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    if (e.button !== 0) return;
    const target = e.target;
    if (
      target instanceof Element &&
      target.closest(
        "[data-dag-node], [data-dag-edge], button, [data-canvas-popover], [data-canvas-toolbar]"
      )
    ) {
      pointerDownClientRef.current = null;
      return;
    }
    pointerDownClientRef.current = {
      x: e.clientX,
      y: e.clientY,
      isBackground: true,
    };
    startPan(e);
  };

  const handleAuxClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (
      e.pointerType === "touch" &&
      activeTouchPointersRef.current.has(e.pointerId)
    ) {
      activeTouchPointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
    }
    const pinch = pinchRef.current;
    if (pinch && activeTouchPointersRef.current.size >= 2) {
      const points = Array.from(activeTouchPointersRef.current.values());
      const rect = containerRectRef.current;
      const midX = (points[0].x + points[1].x) / 2 - (rect?.left ?? 0);
      const midY = (points[0].y + points[1].y) / 2 - (rect?.top ?? 0);
      const distance = Math.max(
        1,
        Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
      );
      const { pan: nextPan, scale: nextScale } = getCanvasPinchCamera(
        pinch,
        distance,
        midX,
        midY
      );
      panRef.current = nextPan;
      scaleRef.current = nextScale;
      queueCameraDomUpdate(nextPan, nextScale);
      return;
    }
    const gesture = touchGestureRef.current;
    if (
      gesture &&
      gesture.pointerId === e.pointerId &&
      !gesture.nodeDragging
    ) {
      const decision = getCanvasHoldDecision({
        pointerType: gesture.pointerType,
        target: gesture.target,
        layoutMode,
        movedDistance: Math.hypot(
          e.clientX - gesture.startX,
          e.clientY - gesture.startY
        ),
        holdElapsedMs: performance.now() - gesture.startedAt,
        isPinching: Boolean(pinchRef.current),
      });
      if (decision === "pan") {
        if (!gesture.panning) {
          if (gesture.holdTimer !== null) {
            window.clearTimeout(gesture.holdTimer);
            gesture.holdTimer = null;
          }
          gesture.panning = true;
          stopCameraAnimation();
          setCameraMotionActive(true);
          setIsDragging(true);
          dragOrigin.current = {
            x: gesture.startX - panRef.current.x,
            y: gesture.startY - panRef.current.y,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        const nextPan = {
          x: e.clientX - dragOrigin.current.x,
          y: e.clientY - dragOrigin.current.y,
        };
        panRef.current = nextPan;
        queueCameraDomUpdate(nextPan, scaleRef.current);
        return;
      }
    }
    if (!isDragging) return;
    const nextPan = {
      x: e.clientX - dragOrigin.current.x,
      y: e.clientY - dragOrigin.current.y,
    };
    panRef.current = nextPan;
    queueCameraDomUpdate(nextPan, scaleRef.current);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") {
      activeTouchPointersRef.current.delete(e.pointerId);
    }

    const gesture = touchGestureRef.current;
    if (gesture && gesture.pointerId === e.pointerId) {
      if (gesture.holdTimer !== null) {
        window.clearTimeout(gesture.holdTimer);
        gesture.holdTimer = null;
      }
      touchGestureRef.current = null;
      pointerDownClientRef.current = null;
      if (gesture.panning) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        commitCameraState();
        setIsDragging(false);
        finishCameraMotion();
        return;
      }
      if (gesture.nodeDragging) {
        // node drag end is handled by node pointer handlers
        return;
      }
      if (gesture.target === "background") {
        const decision = getCanvasHoldDecision({
          pointerType: gesture.pointerType,
          target: gesture.target,
          layoutMode,
          movedDistance: Math.hypot(
            e.clientX - gesture.startX,
            e.clientY - gesture.startY
          ),
          holdElapsedMs: performance.now() - gesture.startedAt,
          isPinching: false,
        });
        if (decision === "tap") {
          setSelectedEdge(null);
          onDeselectNode?.();
        }
      }
      // node/edge taps fall through to their own click handlers
      if (e.pointerType !== "touch") return;
    }

    if (e.pointerType === "touch") {
      if (pinchRef.current && activeTouchPointersRef.current.size < 2) {
        pinchRef.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        commitCameraState();
        if (activeTouchPointersRef.current.size === 1) {
          const [remaining] = Array.from(activeTouchPointersRef.current.values());
          dragOrigin.current = {
            x: remaining.x - panRef.current.x,
            y: remaining.y - panRef.current.y,
          };
          setIsDragging(true);
        } else {
          finishCameraMotion();
        }
        return;
      }
      if (pinchRef.current) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        return;
      }
    }
    if (!isDragging && !cameraMotionActiveRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const down = pointerDownClientRef.current;
    pointerDownClientRef.current = null;
    const tapThreshold = e.pointerType === "mouse" ? 5 : 10;
    if (
      down?.isBackground &&
      e.button === 0 &&
      Math.hypot(e.clientX - down.x, e.clientY - down.y) < tapThreshold
    ) {
      setSelectedEdge(null);
      onDeselectNode?.();
    }
    commitCameraState();
    setIsDragging(false);
    finishCameraMotion();
  };

  const handleWheel = (e: WheelEvent) => {
    if (
      e.target instanceof Element &&
      e.target.closest("[data-canvas-popover], [data-canvas-toolbar]")
    ) {
      return;
    }
    e.preventDefault();
    if (!e.ctrlKey && Math.abs(e.deltaX) > 2) {
      stopCameraAnimation();
      setCameraMotionActive(true);
      const nextPan = {
        x: panRef.current.x - e.deltaX,
        y: panRef.current.y - e.deltaY,
      };
      panRef.current = nextPan;
      queueCameraDomUpdate(nextPan, scaleRef.current);
      scheduleCameraStateCommit();
      return;
    }
    stopCameraAnimation();
    const rect = containerRectRef.current;
    if (!rect) return;
    setCameraMotionActive(true);
    const nextScale = getCanvasWheelScale(
      scaleRef.current,
      e.deltaY,
      e.deltaMode,
      rect.height
    );
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const nextPan = getCanvasZoomPan(
      panRef.current,
      scaleRef.current,
      nextScale,
      cursorX,
      cursorY
    );
    panRef.current = nextPan;
    scaleRef.current = nextScale;
    queueCameraDomUpdate(nextPan, nextScale);
    scheduleCameraStateCommit();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!isActive || !container) return;
    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [isActive, showDots]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = containerRectRef.current;
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - panRef.current.x) / scaleRef.current,
      y: (clientY - rect.top - panRef.current.y) / scaleRef.current,
    };
  };

  const openAddEditor = (screenX: number, screenY: number) => {
    const rect = containerRectRef.current;
    const width = rect?.width ?? 900;
    const height = rect?.height ?? 650;
    const left = Math.max(16, Math.min(screenX, width - 336));
    const top = Math.max(64, Math.min(screenY, height - 250));
    const world = screenToWorld(
      (rect?.left ?? 0) + left + 150,
      (rect?.top ?? 0) + top + 90
    );
    setOpenMenuNodeId(null);
    setEditorTitle("");
    setEditorSummary("");
    setIsAddingExistingWorkspace(false);
    setExistingWorkspaceId("");
    setEditor({
      mode: "add",
      nodeId: null,
      left,
      top,
      worldX: world.x - nodeWidth / 2,
      worldY: world.y - nodeHeight / 2,
    });
  };

  const openEditEditor = (node: GraphNode) => {
    const rect = containerRectRef.current;
    const width = rect?.width ?? 900;
    setOpenMenuNodeId(null);
    setEditorTitle(node.title);
    setEditorSummary(node.summary_hint);
    setIsAddingExistingWorkspace(false);
    setExistingWorkspaceId("");
    setEditor({
      mode: "edit",
      nodeId: node.id,
      left: Math.max(16, Math.min(width / 2 - 150, width - 336)),
      top: 76,
      worldX: node.pos_x,
      worldY: node.pos_y,
    });
  };

  const handleEditorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingEditor) return;
    const addExistingWorkspace =
      nodeKind === "subject" &&
      editor?.mode === "add" &&
      isAddingExistingWorkspace;
    if (addExistingWorkspace && !existingWorkspaceId) {
      onToast("Choose an existing study space to add to this curriculum map.");
      return;
    }
    if (!addExistingWorkspace && !editorTitle.trim()) {
      onToast(
        `${nodeKind === "subject" ? "Subject" : "Concept"} title is required.`
      );
      return;
    }
    setIsSavingEditor(true);
    try {
      if (editor?.mode === "add") {
        if (addExistingWorkspace) {
          if (!onAddExistingWorkspace) {
            throw new Error(
              "Adding an existing study space is not available in this canvas."
            );
          }
          await onAddExistingWorkspace(
            existingWorkspaceId,
            editor.worldX,
            editor.worldY
          );
        } else {
          await onAddNode({
            title: editorTitle,
            summary: editorSummary,
            x: editor.worldX,
            y: editor.worldY,
          });
        }
      } else if (editor?.nodeId) {
        await onEditNode(editor.nodeId, editorTitle, editorSummary);
      }
      setEditor(null);
    } catch (error) {
      showError(error);
    } finally {
      setIsSavingEditor(false);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const target = e.target;
    if (
      target instanceof Element &&
      target.closest("[data-dag-node], button, [data-canvas-popover]")
    ) {
      return;
    }
    const rect = containerRectRef.current;
    if (!rect) return;
    openAddEditor(e.clientX - rect.left - 150, e.clientY - rect.top - 24);
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    node: GraphNode
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;

    const gesture: TouchGestureState = {
      pointerId: e.pointerId,
      pointerType: e.pointerType as "mouse" | "touch" | "pen",
      startX: e.clientX,
      startY: e.clientY,
      startedAt: performance.now(),
      target: "node",
      node,
      holdTimer: null,
      panning: false,
      nodeDragging: false,
    };
    touchGestureRef.current = gesture;
    pointerDownClientRef.current = null;

    if (layoutMode === "free") {
      gesture.holdTimer = window.setTimeout(
        () => beginTouchNodeDrag(e.pointerId),
        CANVAS_LONG_PRESS_MS
      );
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The browser may reject capture for an already-finished pointer.
    }
  };

  const applyNodeDragToDom = (drag: NodeDragState) => {
    const nodeElement = nodeElementsRef.current.get(drag.nodeId);
    if (nodeElement) {
      nodeElement.style.transform = `translate3d(${drag.x}px, ${drag.y}px, 0)`;
      nodeElement.style.willChange = "transform";
    }

    const draggedNode = graphIndexes.nodeMap.get(drag.nodeId);
    if (!draggedNode) return;
    const movedNode = { ...draggedNode, pos_x: drag.x, pos_y: drag.y };
    for (const edgeIndex of graphIndexes.edgeIndicesByNode.get(drag.nodeId) ??
      []) {
      const edge = edges[edgeIndex];
      if (!edge) continue;
      const source =
        edge.source_id === drag.nodeId
          ? movedNode
          : graphIndexes.nodeMap.get(edge.source_id);
      const target =
        edge.target_id === drag.nodeId
          ? movedNode
          : graphIndexes.nodeMap.get(edge.target_id);
      if (!source || !target) continue;
      const group = edgeGroupElementsRef.current.get(
        getEdgeKey(edge.source_id, edge.target_id)
      );
      if (!group) continue;
      const path = getGraphEdgePath(
        source,
        target,
        edgeIndex,
        nodeWidth,
        nodeHeight,
        edgeRouting
      );
      group.querySelectorAll("path").forEach((element) => {
        element.setAttribute("d", path);
      });
    }
  };

  const flushNodeDragFrame = () => {
    if (nodeDragFrameRef.current !== null) {
      window.cancelAnimationFrame(nodeDragFrameRef.current);
      nodeDragFrameRef.current = null;
    }
    if (nodeDragRef.current?.dragging) {
      applyNodeDragToDom(nodeDragRef.current);
    }
  };

  const queueNodeDragDomUpdate = () => {
    if (nodeDragFrameRef.current !== null) return;
    nodeDragFrameRef.current = window.requestAnimationFrame(() => {
      nodeDragFrameRef.current = null;
      const drag = nodeDragRef.current;
      if (drag?.dragging) applyNodeDragToDom(drag);
    });
  };

  const restoreNodeDragDom = (drag: NodeDragState) => {
    const nodeElement = nodeElementsRef.current.get(drag.nodeId);
    if (nodeElement) {
      nodeElement.style.transform = `translate3d(${drag.startX}px, ${drag.startY}px, 0)`;
    }
    applyNodeDragToDom({ ...drag, x: drag.startX, y: drag.startY });
    if (nodeElement) nodeElement.style.willChange = "auto";
  };

  const handleNodePointerMove = (
    e: React.PointerEvent<HTMLButtonElement>,
    nodeId: string
  ) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.nodeId !== nodeId || drag.pointerId !== e.pointerId) return;
    const deltaX = (e.clientX - drag.startClientX) / scaleRef.current;
    const deltaY = (e.clientY - drag.startClientY) / scaleRef.current;
    const dragThreshold =
      e.pointerType === "mouse"
        ? NODE_DRAG_THRESHOLD
        : Math.max(NODE_DRAG_THRESHOLD, 8);
    if (
      !drag.dragging &&
      Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) <
        dragThreshold
    ) {
      return;
    }
    drag.dragging = true;
    e.preventDefault();
    let x = drag.startX + deltaX;
    let y = drag.startY + deltaY;
    if (e.shiftKey) {
      x = Math.round(x / 16) * 16;
      y = Math.round(y / 16) * 16;
    }
    drag.x = x;
    drag.y = y;
    queueNodeDragDomUpdate();
  };

  const handleNodePointerUp = (
    e: React.PointerEvent<HTMLButtonElement>,
    nodeId: string
  ) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.nodeId !== nodeId || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    flushNodeDragFrame();
    nodeDragRef.current = null;
    if (touchGestureRef.current?.pointerId === e.pointerId) {
      touchGestureRef.current = null;
    }
    if (!drag.dragging) return;
    suppressClickNodeId.current = nodeId;
    void onMoveNode(nodeId, drag.x, drag.y)
      .then(() => {
        const nodeElement = nodeElementsRef.current.get(nodeId);
        if (nodeElement) nodeElement.style.willChange = "auto";
      })
      .catch((error) => {
        restoreNodeDragDom(drag);
        showError(error);
      });
  };

  const handleNodePointerCancel = (
    e: React.PointerEvent<HTMLButtonElement>,
    nodeId: string
  ) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.nodeId !== nodeId || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.dragging) {
      flushNodeDragFrame();
      restoreNodeDragDom(drag);
    }
    nodeDragRef.current = null;
    if (touchGestureRef.current?.pointerId === e.pointerId) {
      touchGestureRef.current = null;
    }
  };

  const findInputPortTarget = (
    x: number,
    y: number,
    sourceId: string
  ): { nodeId: string; valid: boolean } | null => {
    let closest: { nodeId: string; distance: number } | null = null;
    const cellX = Math.floor(x / INPUT_PORT_GRID_CELL_SIZE);
    const cellY = Math.floor(y / INPUT_PORT_GRID_CELL_SIZE);
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const cell =
          graphIndexes.inputPortGrid.get(
            `${cellX + offsetX}:${cellY + offsetY}`
          ) ?? [];
        for (const node of cell) {
          const portX = node.pos_x + nodeWidth / 2;
          const portY = node.pos_y;
          const distance = Math.hypot(portX - x, portY - y);
          if (
            distance <= 20 &&
            (!closest || distance < closest.distance)
          ) {
            closest = { nodeId: node.id, distance };
          }
        }
      }
    }
    if (!closest) return null;
    const targetId = closest.nodeId;
    const current = connectionRef.current;
    if (current?.targetId === targetId) {
      return {
        nodeId: targetId,
        valid: current.targetIsValid,
      };
    }
    return {
      nodeId: targetId,
      valid:
        targetId !== sourceId &&
        !graphIndexes.edgeKeys.has(getEdgeKey(sourceId, targetId)) &&
        !canReach(edges, targetId, sourceId),
    };
  };

  const updateConnectionPreview = () => {
    const current = connectionRef.current;
    if (!current) return;
    const target = findInputPortTarget(current.x, current.y, current.sourceId);
    const next = {
      ...current,
      targetId: target?.nodeId ?? null,
      targetIsValid: target?.valid ?? false,
    };
    const targetChanged =
      current.targetId !== next.targetId ||
      current.targetIsValid !== next.targetIsValid;
    connectionRef.current = next;
    if (targetChanged) setConnection(next);

    drawConnectionPath(next);
  };

  const queueConnectionPreviewUpdate = () => {
    if (connectionFrameRef.current !== null) return;
    connectionFrameRef.current = window.requestAnimationFrame(() => {
      connectionFrameRef.current = null;
      updateConnectionPreview();
    });
  };

  const flushConnectionPreviewUpdate = () => {
    if (connectionFrameRef.current !== null) {
      window.cancelAnimationFrame(connectionFrameRef.current);
      connectionFrameRef.current = null;
    }
    updateConnectionPreview();
  };

  const handleOutputPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    node: GraphNode
  ) => {
    e.preventDefault();
    e.stopPropagation();
    containerRectRef.current =
      containerRef.current?.getBoundingClientRect() ??
      containerRectRef.current;
    const world = screenToWorld(e.clientX, e.clientY);
    const next: ConnectionDragState = {
      sourceId: node.id,
      pointerId: e.pointerId,
      x: world.x,
      y: world.y,
      targetId: null,
      targetIsValid: false,
    };
    connectionRef.current = next;
    setConnection(next);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleOutputPointerMove = (
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    const current = connectionRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const world = screenToWorld(e.clientX, e.clientY);
    connectionRef.current = { ...current, x: world.x, y: world.y };
    queueConnectionPreviewUpdate();
  };

  const flashInvalidTarget = (targetId: string) => {
    setInvalidTargetId(targetId);
    if (invalidTargetTimer.current !== null) {
      window.clearTimeout(invalidTargetTimer.current);
    }
    invalidTargetTimer.current = window.setTimeout(() => {
      setInvalidTargetId(null);
      invalidTargetTimer.current = null;
    }, 700);
  };

  const handleOutputPointerUp = (
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.pointerType === "touch") {
      activeTouchPointersRef.current.delete(e.pointerId);
    }
    const current = connectionRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    flushConnectionPreviewUpdate();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    connectionRef.current = null;
    setConnection(null);
    if (!current.targetId) return;

    if (current.targetId === current.sourceId) {
      onToast(`Cannot connect a ${entityLabel} to itself.`);
      flashInvalidTarget(current.targetId);
      return;
    }
    if (
      edges.some(
        (edge) =>
          edge.source_id === current.sourceId &&
          edge.target_id === current.targetId
      )
    ) {
      onToast(`These ${entityPlural} are already connected.`);
      return;
    }
    if (canReach(edges, current.targetId, current.sourceId)) {
      onToast("Cannot connect: circular prerequisite detected.");
      flashInvalidTarget(current.targetId);
      return;
    }
    void runCanvasAction(() =>
      onConnectNodes(current.sourceId, current.targetId!)
    );
  };

  const handleOutputPointerCancel = (
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.pointerType === "touch") {
      activeTouchPointersRef.current.delete(e.pointerId);
    }
    const current = connectionRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    connectionRef.current = null;
    setConnection(null);
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (confirmDeleteNode) {
      if (e.key === "Escape") setConfirmDeleteNode(null);
      return;
    }
    if (e.key === "Escape") {
      if (editor) {
        setEditor(null);
        return;
      }
      if (openMenuNodeId) {
        setOpenMenuNodeId(null);
        return;
      }
      if (selectedEdge) {
        setSelectedEdge(null);
        return;
      }
      if (selectedNodeId && onDeselectNode) {
        onDeselectNode();
        return;
      }
    }
    if (!selectedEdge || (e.key !== "Delete" && e.key !== "Backspace")) return;
    const target = e.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
    ) {
      return;
    }
    e.preventDefault();
    const edge = selectedEdge;
    setSelectedEdge(null);
    void runCanvasAction(() =>
      onDisconnectNodes(edge.sourceId, edge.targetId)
    );
  };

  useEffect(() => {
    if (
      !isActive ||
      (!editor &&
        !selectedEdge &&
        !confirmDeleteNode &&
        !(selectedNodeId && onDeselectNode))
    ) {
      return;
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      event.preventDefault();
      if (confirmDeleteNode) {
        setConfirmDeleteNode(null);
      } else if (editor) {
        setEditor(null);
      } else if (selectedEdge) {
        setSelectedEdge(null);
      } else if (selectedNodeId && onDeselectNode) {
        onDeselectNode();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [
    confirmDeleteNode,
    editor,
    isActive,
    onDeselectNode,
    selectedEdge,
    selectedNodeId,
  ]);

  useEffect(() => {
    if (!isActive || (!openMenuNodeId && !editor && !isMoreMenuOpen)) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          "[data-canvas-popover], [data-node-menu-trigger], [data-canvas-more-menu]"
        )
      ) {
        return;
      }
      setOpenMenuNodeId(null);
      setEditor(null);
      setIsMoreMenuOpen(false);
    };
    window.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      window.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [editor, isActive, isMoreMenuOpen, openMenuNodeId]);

  useLayoutEffect(() => {
    if (!isActive) return;
    applyCameraToDom(panRef.current, scaleRef.current);
    if (cameraMotionActiveRef.current) {
      if (dotGridRef.current) dotGridRef.current.style.opacity = "0";
    } else {
      updateDotGridCamera(panRef.current, scaleRef.current);
      if (dotGridRef.current) {
        dotGridRef.current.style.opacity = showDots ? "1" : "0";
      }
    }
    if (connectionRef.current) {
      drawConnectionPath(connectionRef.current);
    }
  });

  const startLayoutAnimation = () => {
    setIsAnimatingLayout(true);
    if (layoutTimer.current !== null) {
      window.clearTimeout(layoutTimer.current);
    }
    layoutTimer.current = window.setTimeout(() => {
      setIsAnimatingLayout(false);
      layoutTimer.current = null;
    }, 400);
  };

  const resetToAutoLayout = async () => {
    startLayoutAnimation();
    try {
      await onSetLayoutMode("auto");
    } catch (error) {
      showError(error);
      setIsAnimatingLayout(false);
    }
  };

  const realignGrid = async () => {
    startLayoutAnimation();
    try {
      await onRealignGrid();
    } catch (error) {
      showError(error);
      setIsAnimatingLayout(false);
    }
  };

  const openMenu = (nodeId: string) => {
    setOpenMenuNodeId((current) => (current === nodeId ? null : nodeId));
  };

  const layerStep = nodeHeight + verticalGap;
  if (!isActive) {
    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        inert
        className="relative h-full w-full overflow-hidden bg-[var(--color-canvas)]"
      />
    );
  }

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onPointerDownCapture={handlePointerDownCapture}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onAuxClick={handleAuxClick}
      onPointerLeave={() => setHoveredNodeId(null)}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleCanvasKeyDown}
      className={`relative h-full w-full touch-none overflow-hidden bg-[var(--color-canvas)] select-none outline-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      } focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--color-focus-ring)]`}
    >
      <div
        ref={dotGridRef}
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={
          showDots
            ? {
                backgroundImage:
                  "radial-gradient(circle at 0 0, var(--color-canvas-dot) 0.65px, transparent 0.65px)",
                backgroundSize: "24px 24px",
                backgroundPosition: "0 0",
                inset: 0,
                transition: "opacity 70ms linear",
              }
            : { display: "none" }
        }
      />
      <div
        ref={graphTrackRef}
        style={{
          transformOrigin: "0 0",
          transition:
            cameraDuration !== null && !isDragging
            ? `transform ${cameraDuration}ms var(--ease-spring)`
              : "none",
        }}
        className="pointer-events-none absolute left-0 top-0"
      >
        {layoutMode === "auto" &&
          graphIndexes.layerIndices.map((layer) => (
            <div
              key={layer}
              className="absolute rounded-card border border-hairline bg-[var(--color-layer-backdrop)]"
              style={{
                left: graphIndexes.minX - 40,
                top: layer * layerStep - 30,
                width: graphIndexes.maxX - graphIndexes.minX + 80,
                height: nodeHeight + 60,
              }}
            >
              <span className="absolute -top-2.5 left-4 max-w-[calc(100%-2rem)] truncate rounded-xs border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-3">
                {sectionLabels?.get(layer) ?? `Section ${layer + 1}`}
              </span>
            </div>
          ))}

        <svg
          width="1"
          height="1"
          className="pointer-events-none absolute left-0 top-0 overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="arrow-mastered"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-success)" />
            </marker>
            <marker
              id="arrow-locked"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-edge-muted)" />
            </marker>
            <marker
              id="arrow-unlocked"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-edge-active)" />
            </marker>
            <marker
              id="arrow-in-progress"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path
                d="M 0 1 L 10 5 L 0 9 z"
                fill="var(--node-progress-accent)"
              />
            </marker>
          </defs>

          {edges.map((edge, edgeIndex) => {
            const src = graphIndexes.nodeMap.get(edge.source_id);
            const tgt = graphIndexes.nodeMap.get(edge.target_id);
            if (!src || !tgt) return null;

            const isMastered = src.status === "mastered";
            const isLockedPath = tgt.status === "locked";
            const isInProgressPath = src.status === "in_progress";
            const inLineage =
              !focusNodeId ||
              (lineageIds.has(edge.source_id) &&
                lineageIds.has(edge.target_id));
            const isUpstream =
              ancestors.has(edge.source_id) || ancestors.has(edge.target_id);
            const isSelected =
              selectedEdge?.sourceId === edge.source_id &&
              selectedEdge.targetId === edge.target_id;
            const stroke = isSelected
              ? "var(--color-accent)"
              : isMastered
                ? "var(--color-success)"
                : isInProgressPath
                  ? "var(--node-progress-accent)"
                  : isLockedPath
                    ? "var(--color-edge-muted)"
                    : isUpstream
                      ? "var(--color-edge-upstream)"
                      : "var(--color-edge-active)";
            const path = getGraphEdgePath(
              src,
              tgt,
              edgeIndex,
              nodeWidth,
              nodeHeight,
              edgeRouting
            );
            const edgeKey = getEdgeKey(edge.source_id, edge.target_id);

            return (
              <g
                key={`${edge.source_id}-${edge.target_id}`}
                ref={(element) => {
                  if (element) edgeGroupElementsRef.current.set(edgeKey, element);
                  else edgeGroupElementsRef.current.delete(edgeKey);
                }}
                opacity={
                  selectedEdge
                    ? isSelected
                      ? 1
                      : 0.1
                    : inLineage
                      ? focusNodeId
                        ? 1
                        : 0.32
                      : 0.12
                }
              >
                <path
                  data-dag-edge="true"
                  d={path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="16"
                  role="button"
                  tabIndex={0}
                  aria-label={`Select connection from ${src.title} to ${tgt.title}`}
                  aria-keyshortcuts="Enter Space"
                  className="pointer-events-auto cursor-grab outline-none focus:outline-none focus-visible:outline-none active:cursor-grabbing"
                  style={{ pointerEvents: "stroke" }}
                  onFocus={() =>
                    setSelectedEdge({
                      sourceId: edge.source_id,
                      targetId: edge.target_id,
                    })
                  }
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.button !== 0) return;
                    containerRef.current?.focus();
                    const gesture: TouchGestureState = {
                      pointerId: e.pointerId,
                      pointerType: e.pointerType as "mouse" | "touch" | "pen",
                      startX: e.clientX,
                      startY: e.clientY,
                      startedAt: performance.now(),
                      target: "edge",
                      node: null,
                      holdTimer: null,
                      panning: false,
                      nodeDragging: false,
                    };
                    touchGestureRef.current = gesture;
                    try {
                      (e.currentTarget as Element).setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                  onPointerMove={(e) => {
                    const gesture = touchGestureRef.current;
                    if (!gesture || gesture.pointerId !== e.pointerId || gesture.target !== "edge" || gesture.panning) return;
                    const moved = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
                    if (moved > CANVAS_GESTURE_MOVE_THRESHOLD) {
                      gesture.panning = true;
                      startPan(e);
                    }
                  }}
                  onPointerUp={(e) => {
                    const gesture = touchGestureRef.current;
                    if (gesture?.pointerId === e.pointerId && gesture.target === "edge") {
                      const moved = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
                      touchGestureRef.current = null;
                      if (gesture.panning) {
                        if ((e.currentTarget as Element).hasPointerCapture(e.pointerId)) {
                          (e.currentTarget as Element).releasePointerCapture(e.pointerId);
                        }
                        commitCameraState();
                        setIsDragging(false);
                        finishCameraMotion();
                        return;
                      }
                      if (moved <= CANVAS_GESTURE_MOVE_THRESHOLD) {
                        setSelectedEdge({
                          sourceId: edge.source_id,
                          targetId: edge.target_id,
                        });
                      }
                    }
                    if ((e.currentTarget as Element).hasPointerCapture(e.pointerId)) {
                      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
                    }
                  }}
                  onPointerCancel={(e) => {
                    const gesture = touchGestureRef.current;
                    if (gesture?.pointerId === e.pointerId && gesture.target === "edge") {
                      touchGestureRef.current = null;
                      if (gesture.panning) {
                        commitCameraState();
                        setIsDragging(false);
                        finishCameraMotion();
                      }
                    }
                    if ((e.currentTarget as Element).hasPointerCapture(e.pointerId)) {
                      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    containerRef.current?.focus();
                    setSelectedEdge({
                      sourceId: edge.source_id,
                      targetId: edge.target_id,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    setSelectedEdge({
                      sourceId: edge.source_id,
                      targetId: edge.target_id,
                    });
                  }}
                />
                <path
                  data-dag-edge
                  d={path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected ? 3 : focusNodeId && inLineage ? 2.5 : isMastered ? 2 : 1.5}
                  strokeDasharray={isMastered || !isLockedPath ? undefined : "5 5"}
                  markerEnd={
                    isMastered
                      ? "url(#arrow-mastered)"
                      : isInProgressPath
                        ? "url(#arrow-in-progress)"
                        : isLockedPath
                          ? "url(#arrow-locked)"
                          : "url(#arrow-unlocked)"
                  }
                  className="pointer-events-none transition-opacity"
                />
              </g>
            );
          })}

          {connection &&
            (() => {
              const source = graphIndexes.nodeMap.get(connection.sourceId);
              if (!source) return null;
              const x1 = source.pos_x + nodeWidth / 2;
              const y1 = source.pos_y + nodeHeight + 4;
              return (
                <path
                  ref={connectionPathRef}
                  d={`M ${x1} ${y1} C ${x1} ${y1 + 36}, ${connection.x} ${connection.y - 36}, ${connection.x} ${connection.y}`}
                  fill="none"
                  stroke={
                    connection.targetId && !connection.targetIsValid
                      ? "var(--color-danger)"
                      : "var(--color-accent)"
                  }
                  strokeWidth="2"
                  strokeDasharray="5 5"
                />
              );
            })()}
        </svg>

        {selectedEdge &&
          (() => {
            const edgeIndex = edges.findIndex(
              (edge) =>
                edge.source_id === selectedEdge.sourceId &&
                edge.target_id === selectedEdge.targetId
            );
            const source = graphIndexes.nodeMap.get(selectedEdge.sourceId);
            const target = graphIndexes.nodeMap.get(selectedEdge.targetId);
            if (!source || !target || edgeIndex < 0) return null;
            const x =
              (source.pos_x + nodeWidth / 2 + target.pos_x + nodeWidth / 2) / 2;
            const y =
              (source.pos_y +
                nodeHeight +
                target.pos_y) /
                2 +
              ((edgeIndex % 3) - 1) * EDGE_MIDPOINT_STAGGER;
            return (
              <button
                type="button"
                data-canvas-toolbar
                data-disconnect-action
                onClick={() => {
                  const edge = selectedEdge;
                  setSelectedEdge(null);
                  void runCanvasAction(() =>
                    onDisconnectNodes(edge.sourceId, edge.targetId)
                  );
                }}
                className="pointer-events-auto absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-control border border-[var(--color-danger-border)] bg-[var(--color-danger)] px-3 py-1.5 text-[11px] font-medium text-[var(--color-danger-foreground)] shadow-overlay transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-danger)]"
                style={{ left: x, top: y }}
                title="Disconnect"
                aria-label={`Disconnect ${source.title} from ${target.title}`}
              >
                Disconnect
              </button>
            );
          })()}

        {displayNodes.map((node) => {
          const isSelected = !selectedEdge && node.id === selectedNodeId;
          const isLocked = node.status === "locked";
          const isMastered = node.status === "mastered";
          const isInProgress = node.status === "in_progress";
          const inLineage = !focusNodeId || lineageIds.has(node.id);
          const stateStyle =
            nodeKind === "subject"
              ? "node-subject"
              : isMastered
                ? "node-mastered"
                : isInProgress
                  ? "node-progress"
                  : isLocked
                    ? "node-locked"
                    : "node-unlocked";
          const stateIcon = isMastered
            ? "text-[var(--color-success)]"
            : isInProgress
              ? "text-[var(--node-progress-accent)]"
              : isLocked
                ? "text-[var(--color-edge-muted)]"
                : "text-[var(--color-accent)]";
          const prerequisiteCount =
            graphIndexes.prerequisiteCounts.get(node.id) ?? 0;
          const canConnectToNode = Boolean(
            connection && validTargetIds.has(node.id)
          );
          const isActiveConnectionNode =
            connection?.sourceId === node.id || canConnectToNode;
          const hasInputConnection =
            connection?.targetId === node.id && connection.targetIsValid;
          const hasInvalidInputConnection =
            connection?.targetId === node.id && !connection.targetIsValid;
          const inputPortColor = isMastered
            ? "bg-[var(--color-success)]"
            : isInProgress
              ? "bg-[var(--node-progress-accent)]"
              : isLocked
                ? "bg-[var(--color-edge-muted)]"
                : "bg-[var(--color-accent)]";
          const rootTag =
            prerequisiteCount === 0
              ? "Foundation"
              : `${prerequisiteCount} prereq${prerequisiteCount === 1 ? "" : "s"}`;
          const progressLabel = nodeKind === "subject"
            ? node.is_hydrated
              ? "Study space created"
              : "Study space not linked"
            : isMastered
            ? "Mastered"
            : isInProgress
              ? quizNodeIds.has(node.id)
                ? "Quiz ready"
                : node.is_hydrated
                  ? "Lesson hydrated"
                  : "In progress"
              : isLocked
                ? "Locked"
                : node.is_hydrated
                  ? "Lesson hydrated"
                  : "Lesson not yet prepared";
          const isDueRepair =
            nodeKind !== "subject" && dueNodeIds?.has(node.id) === true;
          const dragTransition = isAnimatingLayout
            ? "transform 350ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "none";

          return (
            <div
              key={node.id}
              ref={(element) => {
                if (element) nodeElementsRef.current.set(node.id, element);
                else nodeElementsRef.current.delete(node.id);
              }}
              data-dag-node
              data-dag-node-id={node.id}
              onMouseEnter={() => setHoveredNodeId(node.id)}
              onMouseLeave={() => setHoveredNodeId(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setOpenMenuNodeId(node.id);
              }}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: nodeWidth,
                height: nodeHeight,
                transform: `translate3d(${node.pos_x}px, ${node.pos_y}px, 0)`,
                zIndex: isSelected ? 20 : hoveredNodeId === node.id ? 30 : 1,
                transition: dragTransition,
              }}
              className={`group pointer-events-auto ${
                connection
                  ? isActiveConnectionNode
                    ? "opacity-100"
                    : "opacity-25"
                  : inLineage
                    ? "opacity-100"
                    : "opacity-25"
              }`}
            >
              <button
                type="button"
                data-guide-action={
                  nodeKind !== "subject" && !isLocked ? "lesson-open" : undefined
                }
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onPointerMove={(e) => handleNodePointerMove(e, node.id)}
                onPointerUp={(e) => handleNodePointerUp(e, node.id)}
                onPointerCancel={(e) => handleNodePointerCancel(e, node.id)}
                onClick={() => {
                  if (suppressClickNodeId.current === node.id) {
                    suppressClickNodeId.current = null;
                    return;
                  }
                  setSelectedEdge(null);
                  onSelectNode(node.id);
                }}
                aria-label={`${node.title}, ${node.status}`}
                title={
                  scale < 0.72
                    ? `${node.title}${node.summary_hint ? ` — ${stripMathMarkup(node.summary_hint)}` : ""}`
                    : undefined
                }
                className={`relative flex h-full w-full flex-col justify-between overflow-hidden rounded-card border text-left transition-[border-color,box-shadow,opacity] duration-150 ease-[var(--ease-snap)] shadow-card ${stateStyle} ${
                  layoutMode === "free"
                    ? "cursor-move active:cursor-grabbing"
                    : isLocked && nodeKind !== "subject"
                      ? "cursor-not-allowed"
                      : "cursor-pointer hover:border-strong-line"
                } ${
                  nodeDensity === "compact" ? "px-3 py-2" : "px-3.5 py-2.5"
                } ${
                  isSelected
                    ? "ring-2 ring-accent ring-offset-2 ring-offset-canvas"
                    : ""
                }`}
              >
                <div className="flex min-h-0 flex-1 items-start justify-between gap-2 pr-5">
                  <div className="min-w-0">
                    <span
                      className={`block font-medium leading-[1.28] ${
                        scale < 0.72
                          ? "line-clamp-3 text-[13.5px]"
                          : nodeDensity === "compact"
                            ? "line-clamp-2 text-[11px]"
                            : "line-clamp-2 text-[12px]"
                      }`}
                    >
                      {node.title}
                    </span>
                    {node.summary_hint && scale >= 0.72 && (
                      <div className="mt-1 line-clamp-2 text-[10px] leading-snug text-ink-3">
                        {stripMathMarkup(node.summary_hint)}
                      </div>
                    )}
                  </div>
                  <span className={`mt-0.5 shrink-0 ${stateIcon}`}>
                    {nodeKind === "subject" ? (
                      node.is_hydrated ? (
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-success"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-label="Study space created"
                        />
                      ) : (
                        <BookOpen
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      )
                    ) : isMastered ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    ) : isLocked ? (
                      <Lock
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    ) : isInProgress ? (
                      <Sparkles
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    ) : (
                      <Play
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10px]">
                  {nodeKind === "subject" && node.is_hydrated ? (
                    <span
                      className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-success"
                      aria-label="Study space created for this subject"
                      title="This subject already has a study space"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
                      <span className="truncate">Linked</span>
                    </span>
                  ) : nodeKind === "subject" ? (
                    <span className="inline-flex items-center font-medium text-ink-3 opacity-70 transition-colors group-hover:text-accent group-hover:opacity-100 group-focus-visible:text-accent group-focus-visible:opacity-100">
                      + Link space
                    </span>
                  ) : isDueRepair ? (
                    <span
                      className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-warning"
                      title="Needs repair · ~3 min · +15 XP"
                    >
                      <RefreshCw
                        className="h-3 w-3 shrink-0"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                      <span className="truncate">Repair · ~3 min</span>
                    </span>
                  ) : (
                    <span className="truncate text-ink-3">
                      {progressLabel}
                    </span>
                  )}
                  <span
                    className={`shrink-0 font-mono tabular-nums ${
                      isLocked && node.in_degree_unmastered > 0
                        ? "text-warning"
                        : "text-ink-3"
                    }`}
                  >
                    {isLocked && node.in_degree_unmastered > 0
                      ? `${node.in_degree_unmastered} to unlock`
                      : rootTag}
                  </span>
                </div>
                <span
                  className={`absolute inset-x-0 bottom-0 h-1 ${
                    isMastered
                      ? "bg-success"
                      : isInProgress
                        ? "bg-[var(--node-progress-accent)]"
                        : isLocked
                          ? "bg-[var(--color-edge-muted)]"
                          : "bg-accent"
                  }`}
                  aria-hidden="true"
                />
              </button>

              {hoveredNodeId === node.id &&
                scale < 0.72 &&
                !openMenuNodeId &&
                !isDragging && (
                  <div
                    role="tooltip"
                    aria-hidden="true"
                    style={{
                      transform: `translateX(-50%) scale(${Math.min(2.2, 1 / Math.max(scale, 0.35))})`,
                      transformOrigin: "bottom center",
                    }}
                    className="pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 z-40 w-[230px] rounded-card border border-hairline bg-overlay p-2.5 text-left shadow-overlay"
                  >
                    <p className="text-[12.5px] font-semibold leading-snug text-ink-1">
                      {node.title}
                    </p>
                    {node.summary_hint && (
                      <p className="mt-1 line-clamp-3 text-[11.5px] leading-relaxed text-ink-2">
                        {stripMathMarkup(node.summary_hint)}
                      </p>
                    )}
                    <p className="mt-1.5 font-mono text-[10.5px] text-ink-3">
                      {isMastered
                        ? "Mastered"
                        : isDueRepair
                          ? "Needs review"
                          : isLocked
                            ? `${node.in_degree_unmastered} prereq left`
                            : isInProgress
                              ? "In progress"
                              : "Ready"}
                    </p>
                  </div>
                )}

              <button
                type="button"
                data-node-menu-trigger
                aria-label={`Show actions for ${node.title}`}
                title={showEntityActionsLabel}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  openMenu(node.id);
                }}
                className={`pointer-events-auto absolute right-1 top-1 z-30 rounded-[4px] border border-hairline bg-raised p-1 text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus:opacity-100 group-hover:opacity-100 ${
                  isSelected ? "opacity-100" : "opacity-0"
                }`}
              >
                <MoreHorizontal
                  className="h-3.5 w-3.5"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                aria-label={`Connect ${node.title} to what comes first`}
                title="Connect to"
                onPointerDown={(e) => e.stopPropagation()}
                className={`canvas-connection-port pointer-events-auto absolute -top-[5px] left-1/2 z-20 h-[10px] w-[10px] -translate-x-1/2 rounded-full border-2 transition ${
                  hasInvalidInputConnection || invalidTargetId === node.id
                    ? "bg-danger ring-4 ring-[color-mix(in_srgb,var(--color-danger)_28%,transparent)]"
                    : hasInputConnection
                      ? "bg-success ring-4 ring-[color-mix(in_srgb,var(--color-success)_28%,transparent)]"
                      : canConnectToNode
                        ? "z-30 scale-150 bg-accent ring-4 ring-[color-mix(in_srgb,var(--color-accent)_28%,transparent)]"
                        : inputPortColor
                }`}
                style={{ borderColor: "var(--surface-raised)" }}
              />

              <button
                type="button"
                aria-label={`Connect from ${node.title}`}
                title="Connect from"
                onPointerDown={(e) => handleOutputPointerDown(e, node)}
                onPointerMove={handleOutputPointerMove}
                onPointerUp={handleOutputPointerUp}
                onPointerCancel={handleOutputPointerCancel}
                className={`canvas-connection-port touch-none pointer-events-auto absolute -bottom-[5px] left-1/2 z-20 h-[10px] w-[10px] -translate-x-1/2 rounded-full border-2 transition hover:scale-150 ${
                  isMastered
                    ? "bg-success"
                    : isInProgress
                      ? "bg-[var(--node-progress-accent)]"
                      : isLocked
                        ? "bg-[var(--color-edge-muted)]"
                        : "bg-accent"
                }`}
                style={{ borderColor: "var(--surface-raised)" }}
              />

            </div>
          );
        })}
      </div>

      {menuNode && (
        <ScreenSpacePopover
          open={Boolean(menuNode)}
          anchorRect={getNodeScreenRect(menuNode.id)}
          onClose={closeNodeMenu}
          zIndex={nodeMenuLayer.zIndex}
          width={208}
          offset={8}
          role="menu"
          className="rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
          dataAttributes={{ "data-canvas-popover": "true" }}
          excludeSelector='[data-node-menu-trigger]'
        >
          <button
            type="button"
            onClick={() => {
              const node = menuNode;
              closeNodeMenu();
              openEditEditor(node);
            }}
            className="flex min-h-11 w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-left text-[13px] font-medium text-ink-1 hover:bg-[var(--color-hover)] shell:min-h-0 shell:text-[12px]"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            {editEntityLabel}
          </button>
          {(graphIndexes.connectionsByNode.get(menuNode.id) ?? []).length > 0 && (
            <div className="my-1 border-t border-hairline pt-1">
              <p className="px-2.5 py-1 text-[11px] font-medium text-ink-3">
                Connections
              </p>
              {(graphIndexes.connectionsByNode.get(menuNode.id) ?? []).map((edge) => {
                const isPrerequisite = edge.target_id === menuNode.id;
                const otherNode = graphIndexes.nodeMap.get(
                  isPrerequisite ? edge.source_id : edge.target_id
                );
                if (!otherNode) return null;
                const relation = isPrerequisite ? "what comes first" : "what comes next";
                return (
                  <button
                    key={`${edge.source_id}-${edge.target_id}`}
                    type="button"
                    aria-label={`Disconnect ${relation} ${otherNode.title}`}
                    title={`Disconnect ${otherNode.title}`}
                    onClick={() => {
                      setOpenMenuNodeId(null);
                      setSelectedEdge(null);
                      void runCanvasAction(() =>
                        onDisconnectNodes(edge.source_id, edge.target_id)
                      );
                    }}
                    className="flex min-h-11 w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-left text-[12px] text-ink-1 transition hover:bg-[var(--color-hover)] shell:min-h-0 shell:text-[11px]"
                  >
                    <X className="h-3 w-3 shrink-0 text-ink-3" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">Disconnect {relation}</span>
                      <span className="block truncate text-[10px] text-ink-3">
                        {otherNode.title}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              const node = menuNode;
              setOpenMenuNodeId(null);
              setConfirmDeleteNode(node);
            }}
            className="flex min-h-11 w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-left text-[13px] font-medium text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0 shell:text-[12px]"
          >
            <Archive className="h-3.5 w-3.5" />
            {nodeKind === "subject" ? "Remove subject" : "Archive concept"}
          </button>
        </ScreenSpacePopover>
      )}

      {selectedPopupNode && renderSelectedNodeActions && (() => {
        const anchorRect = getNodeScreenRect(selectedPopupNode.id);
        if (!anchorRect) return null;
        const isMobile = window.innerWidth < SHELL_BREAKPOINT;
        if (isMobile) {
          return createPortal(
            <div
              data-canvas-toolbar
              aria-label={`${selectedPopupNode.title} actions`}
              onPointerDown={(event) => event.stopPropagation()}
              className="pointer-events-auto fixed inset-x-0 bottom-0 max-h-[65dvh] overflow-y-auto rounded-t-sheet border-t border-hairline bg-overlay p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-overlay"
              style={{ zIndex: selectedNodeLayer.zIndex }}
            >
              <div className="mobile-sheet-handle -mt-2 mb-3" aria-hidden="true" />
              {renderSelectedNodeActions(selectedPopupNode)}
            </div>,
            getPopupRoot()
          );
        }
        const popupWidth = 280;
        const viewportPadding = 8;
        const left = Math.min(
          Math.max(viewportPadding, anchorRect.left + anchorRect.width / 2 - popupWidth / 2),
          Math.max(viewportPadding, window.innerWidth - popupWidth - viewportPadding)
        );
        const estimatedHeight = 140;
        const spaceBelow = window.innerHeight - anchorRect.bottom - viewportPadding;
        const spaceAbove = anchorRect.top - viewportPadding;
        const placeAbove = spaceBelow < Math.min(estimatedHeight, 120) && spaceAbove > spaceBelow;
        const top = placeAbove
          ? Math.max(viewportPadding, anchorRect.top - estimatedHeight - 10)
          : Math.min(window.innerHeight - viewportPadding - estimatedHeight, anchorRect.bottom + 10);
        return createPortal(
          <div
            data-canvas-toolbar
            aria-label={`${selectedPopupNode.title} actions`}
            onPointerDown={(event) => event.stopPropagation()}
            className="pointer-events-auto fixed rounded-card border border-hairline bg-overlay p-2 shadow-overlay backdrop-blur-sm"
            style={{
              left,
              top,
              width: popupWidth,
              maxHeight: "min(320px, calc(100vh - 16px))",
              overflowY: "auto",
              zIndex: selectedNodeLayer.zIndex,
            }}
          >
            {renderSelectedNodeActions(selectedPopupNode)}
          </div>,
          getPopupRoot()
        );
      })()}

      {editor && (
        <form
          data-canvas-popover
          onSubmit={(e) => void handleEditorSubmit(e)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-x-0 bottom-0 z-[var(--z-modal)] max-h-[85dvh] overflow-y-auto rounded-t-sheet border-t border-hairline bg-overlay p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink-1 shadow-overlay shell:absolute shell:inset-auto shell:bottom-auto shell:z-40 shell:max-h-[calc(100%_-_5rem)] shell:w-[320px] shell:max-w-[calc(100%_-_2rem)] shell:rounded-card shell:border shell:pb-4"
          style={window.innerWidth >= SHELL_BREAKPOINT ? { left: editor.left, top: editor.top } : undefined}
        >
          <div className="mobile-sheet-handle -mt-2 mb-3 shell:hidden" aria-hidden="true" />
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-ink-1 shell:text-[13px]">
              {editor.mode === "add"
                ? `Add ${nodeKind} node`
                : `Edit ${nodeKind}`}
            </h2>
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-[4px] text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-auto shell:w-auto shell:p-1"
              aria-label={`Close ${nodeKind} editor`}
            >
              <X className="h-4 w-4 shell:h-3.5 shell:w-3.5" />
            </button>
          </div>
          {nodeKind === "subject" &&
            editor.mode === "add" &&
            onAddExistingWorkspace && (
              <div className="mb-3 grid grid-cols-2 gap-0.5 rounded-control border border-hairline bg-well p-0.5">
                <button
                  type="button"
                  onClick={() => setIsAddingExistingWorkspace(false)}
                  aria-pressed={!isAddingExistingWorkspace}
                  className={`rounded-[4px] border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    !isAddingExistingWorkspace
                      ? "border-hairline bg-raised text-ink-1"
                      : "border-transparent text-ink-3 hover:text-ink-1"
                  }`}
                >
                  New subject
                </button>
                <button
                  type="button"
                  disabled={existingWorkspaces.length === 0}
                  onClick={() => setIsAddingExistingWorkspace(true)}
                  aria-pressed={isAddingExistingWorkspace}
                  className={`rounded-[4px] border px-2 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    isAddingExistingWorkspace
                      ? "border-hairline bg-raised text-ink-1"
                      : "border-transparent text-ink-3 hover:text-ink-1"
                  }`}
                >
                  Existing study space
                </button>
              </div>
            )}
          {nodeKind === "subject" &&
          editor.mode === "add" &&
          isAddingExistingWorkspace ? (
            <label className="block text-[12px] font-medium text-ink-2">
              Study space not yet in this map
              <select
                autoFocus={window.innerWidth >= SHELL_BREAKPOINT}
                required
                value={existingWorkspaceId}
                onChange={(event) =>
                  setExistingWorkspaceId(event.target.value)
                }
                className="mt-1.5 min-h-11 w-full rounded-control border border-hairline bg-well px-2.5 py-2 text-[16px] text-ink-1 outline-none focus:border-accent shell:min-h-0 shell:text-xs"
              >
                <option value="" disabled>
                  Select study space
                </option>
                {existingWorkspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="block text-[12px] font-medium text-ink-2">
                {nodeKind === "subject" ? "Subject title" : "Concept title"}
                <input
                  autoFocus={window.innerWidth >= SHELL_BREAKPOINT}
                  value={editorTitle}
                  onChange={(e) => setEditorTitle(e.target.value)}
                  maxLength={120}
                  required
                  className="mt-1.5 min-h-11 w-full rounded-control border border-hairline bg-well px-2.5 py-2 text-[16px] text-ink-1 outline-none focus:border-accent shell:min-h-0 shell:text-xs"
                  placeholder={
                    nodeKind === "subject"
                      ? "e.g. Data structures"
                      : "e.g. Graph traversal"
                  }
                />
              </label>
              <label className="mt-3 block text-[12px] font-medium text-ink-2">
                Short summary <span className="font-normal text-ink-3">(optional)</span>
                <textarea
                  value={editorSummary}
                  onChange={(e) => setEditorSummary(e.target.value)}
                  maxLength={240}
                  rows={3}
                  className="mt-1.5 w-full resize-none rounded-control border border-hairline bg-well px-2.5 py-2 text-[16px] text-ink-1 outline-none focus:border-accent shell:text-xs"
                  placeholder="What will you learn?"
                />
              </label>
            </>
          )}
          <div className="mt-4 flex justify-end gap-2 shell:mt-3">
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="min-h-11 rounded-control px-4 py-1.5 text-[13px] font-medium text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0 shell:px-3 shell:text-[12px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingEditor}
              className="min-h-11 rounded-control bg-accent-btn px-4 py-1.5 text-[13px] font-medium text-accent-fg hover:brightness-105 disabled:opacity-60 shell:min-h-0 shell:px-3 shell:text-[12px]"
            >
              {isSavingEditor
                ? "Saving…"
                : editor.mode === "add"
                  ? isAddingExistingWorkspace
                    ? "Add study space"
                    : `Create ${nodeKind === "subject" ? "subject" : "concept"}`
                  : "Save changes"}
            </button>
          </div>
        </form>
      )}

      {confirmDeleteNode && (
        <ConfirmDeleteModal
          mode={nodeKind === "subject" ? "delete" : "archive"}
          title={nodeKind === "subject" ? "Remove subject?" : "Archive concept?"}
          itemName={confirmDeleteNode.title}
          description={
            nodeKind === "subject"
              ? "This removes the subject and its connections from this curriculum map. Its linked study space stays unchanged."
              : "This moves the concept, its lesson, quiz, flashcards, worked examples, and connections to Archive. Restore them later or delete them permanently from Archive."
          }
          impactItems={[
            {
              label: "Connections removed",
              value: edges.filter(
                (edge) =>
                  edge.source_id === confirmDeleteNode.id ||
                  edge.target_id === confirmDeleteNode.id
              ).length,
            },
            {
              label: nodeKind === "subject" ? "Linked study space" : "Lesson ready",
              value: confirmDeleteNode.is_hydrated === 1 ? "Yes" : "No",
            },
          ]}
          deleteLabel={nodeKind === "subject" ? "Remove subject" : "Archive concept"}
          onCancel={() => setConfirmDeleteNode(null)}
          onConfirm={() => deleteNode(confirmDeleteNode)}
          onError={showError}
        />
      )}
      {showArchivedConcepts &&
        workspaceId &&
        onRestoreArchivedNode &&
        onPermanentlyDeleteArchivedNode && (
        <ArchivedConceptsDialog
          workspaceId={workspaceId}
          onRestore={onRestoreArchivedNode}
          onPermanentlyDelete={onPermanentlyDeleteArchivedNode}
          onClose={() => setShowArchivedConcepts(false)}
          onToast={onToast}
        />
      )}

      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="pointer-events-auto max-w-sm rounded-card border border-hairline bg-raised p-6 text-center">
            <p className="text-[12px] text-ink-3">
              {nodeKind === "subject" ? "Blank curriculum map" : "Blank study space"}
            </p>
            <h2 className="mt-2 font-serif text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink-1">
              {nodeKind === "subject" ? "Add your first subject" : "Add your first concept"}
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
              {nodeKind === "subject"
                ? "Add subjects, then connect what comes first."
                : "Add concepts, then connect what comes first."}
            </p>
            <button
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                const rect = containerRef.current?.getBoundingClientRect();
                openAddEditor(
                  (rect?.width ?? 900) / 2 - 150,
                  (rect?.height ?? 650) / 2 - 100
                );
              }}
              className="mt-4 min-h-11 rounded-control bg-accent-btn px-4 py-2 text-[13px] font-medium text-accent-fg transition hover:brightness-105 shell:min-h-0"
            >
              {nodeKind === "subject" ? "Add first subject" : "Add first concept"}
            </button>
            <p className="mt-2.5 text-[12px] text-ink-3">
              <span className="shell:hidden">You can also use More in the canvas toolbar.</span>
              <span className="hidden shell:inline">You can also use {addEntityLabel} in the canvas toolbar.</span>
            </p>
          </div>
        </div>
      )}

      <div
        data-canvas-toolbar
        data-canvas-main-toolbar
        className={`absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-20 flex max-w-[calc(100%-6rem)] items-center ${
          isToolbarExpanded
            ? "flex-wrap gap-1.5 rounded-control border border-hairline bg-[color-mix(in_srgb,var(--surface-raised)_95%,transparent)] p-1 shadow-overlay backdrop-blur-sm"
            : "h-11 w-11 justify-center rounded-control border border-hairline bg-[color-mix(in_srgb,var(--surface-raised)_95%,transparent)] p-1 shadow-overlay backdrop-blur-sm"
        }`}
      >
        <div
          aria-hidden={!isToolbarExpanded}
          inert={!isToolbarExpanded}
          data-canvas-primary-controls
          className={`flex min-w-0 flex-nowrap items-center gap-1.5 overflow-hidden whitespace-nowrap transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${
            isToolbarExpanded
              ? "max-w-[1000px] translate-x-0 opacity-100"
              : "pointer-events-none max-w-0 -translate-x-2 opacity-0"
          }`}
        >
        <div
          className="flex items-center gap-0.5 rounded-[4px] bg-well p-0.5"
        >
          {showHistoryControls && (
            <div
              data-canvas-history-controls
              className="flex items-center gap-0.5"
            >
              <button
                type="button"
                disabled={!canUndo}
                onClick={() => void runCanvasAction(onUndo)}
                className="tactile-control rounded-[4px] p-1.5 text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:cursor-not-allowed disabled:opacity-40"
                title="Undo (Ctrl + Z)"
                aria-label="Undo"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={() => void runCanvasAction(onRedo)}
                className="tactile-control rounded-[4px] p-1.5 text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:cursor-not-allowed disabled:opacity-40"
                title="Redo (Ctrl + Y)"
                aria-label="Redo"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <div className="mx-1 h-4 w-px bg-hairline" />
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              animateCamera(170);
              const rect = containerRef.current?.getBoundingClientRect();
              if (!rect) return;
              const nextScale = Math.min(
                CANVAS_MAX_SCALE,
                Number((scaleRef.current + 0.15).toFixed(2))
              );
              const nextPan = getCanvasZoomPan(
                panRef.current,
                scaleRef.current,
                nextScale,
                rect.width / 2,
                rect.height / 2
              );
              panRef.current = nextPan;
              scaleRef.current = nextScale;
              setPan(nextPan);
              setScale(nextScale);
            }}
            className="tactile-control rounded-[4px] p-1.5 text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <span className="min-w-[36px] px-1 text-center font-mono text-[11px] tabular-nums text-ink-3">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              animateCamera(170);
              const rect = containerRef.current?.getBoundingClientRect();
              if (!rect) return;
              const nextScale = Math.max(
                CANVAS_MIN_SCALE,
                Number((scaleRef.current - 0.15).toFixed(2))
              );
              const nextPan = getCanvasZoomPan(
                panRef.current,
                scaleRef.current,
                nextScale,
                rect.width / 2,
                rect.height / 2
              );
              panRef.current = nextPan;
              scaleRef.current = nextScale;
              setPan(nextPan);
              setScale(nextScale);
            }}
            className="tactile-control rounded-[4px] p-1.5 text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <div className="mx-1 h-4 w-px bg-hairline" />
          <button
            type="button"
            onClick={fitGraph}
            className="tactile-control flex items-center gap-1 rounded-[4px] px-2 py-1 text-[12px] font-medium text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
            title="Fit to screen"
            aria-label="Fit to screen"
          >
            <Compass className="h-3.5 w-3.5 text-accent" />
            <span data-canvas-fit-label>Fit to screen</span>
          </button>
        </div>
        <div
          data-canvas-layout-controls
          className="flex items-center gap-1"
        >
          <div className="h-5 w-px bg-hairline" aria-hidden="true" />
          <div className="flex items-center rounded-control border border-hairline bg-well p-0.5">
            <button
              type="button"
              onClick={() => void runCanvasAction(() => onSetLayoutMode("auto"))}
              className={`rounded-[4px] border px-2.5 py-1 text-[11px] font-medium transition ${
                layoutMode === "auto"
                  ? "border-hairline bg-raised text-ink-1"
                  : "border-transparent text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
              }`}
            >
              Auto layout
            </button>
            <button
              type="button"
              onClick={() => void runCanvasAction(() => onSetLayoutMode("free"))}
              className={`rounded-[4px] border px-2.5 py-1 text-[11px] font-medium transition ${
                layoutMode === "free"
                  ? "border-hairline bg-raised text-ink-1"
                  : "border-transparent text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
              }`}
            >
              Freeform
            </button>
          </div>
          <div className="h-5 w-px bg-hairline" aria-hidden="true" />
        </div>
        <div
          data-canvas-add-controls
          className="flex items-center gap-0.5 rounded-control border border-hairline bg-well p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              const rect = containerRef.current?.getBoundingClientRect();
              openAddEditor((rect?.width ?? 900) / 2 - 150, 70);
            }}
            className="flex items-center gap-1 rounded-[4px] bg-accent-btn px-2.5 py-1 text-[11px] font-medium text-accent-fg hover:brightness-105"
          >
            <Plus
              className="h-3.5 w-3.5"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
            {addEntityLabel}
          </button>
        </div>
        </div>
        <div
          data-canvas-more-menu
          className={`canvas-more-menu relative ${
            isToolbarExpanded
              ? hasDesktopMoreItems
                ? ""
                : "shell:hidden"
              : "hidden"
          }`}
        >
          <button
            ref={moreButtonRef}
            type="button"
            onClick={() => setIsMoreMenuOpen((open) => !open)}
            aria-expanded={isMoreMenuOpen}
            aria-haspopup="menu"
            className="flex min-h-8 cursor-pointer items-center rounded-[4px] border border-hairline bg-raised px-2.5 text-[12px] font-medium text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline"
          >
            More
          </button>
          {isMoreMenuOpen && (
            <ScreenSpacePopover
              open={isMoreMenuOpen}
              anchorRect={moreButtonRef.current?.getBoundingClientRect() ?? null}
              onClose={closeMoreMenu}
              zIndex={moreMenuLayer.zIndex}
              width={208}
              offset={8}
              role="menu"
              className="flex min-w-48 flex-col gap-0.5 rounded-card border border-hairline bg-overlay p-1 text-ink-1 shadow-overlay"
              dataAttributes={{ "data-canvas-more-menu": "true" }}
              excludeSelector='[data-canvas-more-menu] > button[aria-haspopup="menu"]'
            >
              {showHistoryControls && (
                <div
                  role="group"
                  aria-label="History"
                  data-canvas-mobile-history
                  className="hidden"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canUndo}
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      void runCanvasAction(onUndo);
                    }}
                    className="w-full rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canRedo}
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      void runCanvasAction(onRedo);
                    }}
                    className="w-full rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Redo
                  </button>
                </div>
              )}
              <div
                role="group"
                aria-label="Layout and editing"
                data-canvas-mobile-layout
                className="hidden"
              >
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={layoutMode === "auto"}
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    void runCanvasAction(() => onSetLayoutMode("auto"));
                  }}
                  className={`w-full rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)] ${
                    layoutMode === "auto"
                      ? "bg-well text-ink-1"
                      : "text-ink-2"
                  }`}
                >
                  Auto layout
                </button>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={layoutMode === "free"}
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    void runCanvasAction(() => onSetLayoutMode("free"));
                  }}
                  className={`w-full rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)] ${
                    layoutMode === "free"
                      ? "bg-well text-ink-1"
                      : "text-ink-2"
                  }`}
                >
                  Freeform
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    const rect = containerRef.current?.getBoundingClientRect();
                    openAddEditor((rect?.width ?? 900) / 2 - 150, 70);
                  }}
                  className="w-full rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)]"
                >
                  {addEntityLabel}
                </button>
              </div>
              {layoutMode === "free" && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      void resetToAutoLayout();
                    }}
                    className="rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)]"
                    title="Restore the automatic layout"
                  >
                    Restore automatic layout
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      void realignGrid();
                    }}
                    className="rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)]"
                    title={`Snap ${entityPlural} to the grid`}
                  >
                    Snap to grid
                  </button>
                </>
              )}
              {showArchiveControls && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!workspaceId}
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setShowArchivedConcepts(true);
                  }}
                  className="flex items-center gap-2 rounded-[4px] px-3 py-2 text-left text-[12px] font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  title="View archived concepts"
                >
                  <Archive
                    className="h-4 w-4"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  Archived concepts
                </button>
              )}
            </ScreenSpacePopover>
          )}
        </div>
        <button
          data-canvas-toolbar-toggle
          type="button"
          onClick={() => setIsToolbarExpanded((expanded) => !expanded)}
          className="group/canvas-toolbar flex min-h-8 min-w-8 items-center justify-center rounded-[4px] text-ink-3 motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline motion-reduce:transition-none"
          aria-expanded={isToolbarExpanded}
          aria-label={
            isToolbarExpanded ? "Collapse canvas toolbar" : "Expand canvas toolbar"
          }
          title={isToolbarExpanded ? "Collapse toolbar" : "Expand toolbar"}
        >
          {isToolbarExpanded ? (
            <ChevronLeft
              className="h-4 w-4"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="h-4 w-4"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          )}
        </button>
      </div>
      {minimap && !minimap.hasVisibleNodes && (
        <div
          data-canvas-toolbar
          className="absolute right-3 top-3 z-30 w-[172px] rounded-card border border-hairline bg-overlay p-2 shadow-overlay backdrop-blur-sm shell:right-4 shell:top-14"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium text-ink-1">
              Graph off screen
            </span>
            <button
              type="button"
              data-compact-control="true"
              onClick={fitGraph}
              title="Fit to screen"
              aria-label="Fit to screen"
              className="flex shrink-0 items-center gap-1 rounded-[4px] border border-hairline bg-well px-2 py-1 text-[11px] font-medium text-ink-1 hover:bg-[var(--color-hover)] shell:py-0.5 shell:text-[10px]"
            >
              <Compass
                className="h-3 w-3 text-accent"
                style={{ transform: `rotate(${minimap.direction}deg)` }}
              />
              Fit
            </button>
          </div>
          <button
            type="button"
            aria-label="Navigate to a location in the map overview"
            title="Click the overview to navigate"
            className="block h-[88px] w-full overflow-hidden rounded-[4px] border border-hairline bg-canvas"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const mapX =
                ((event.clientX - rect.left) / rect.width) * minimap.width;
              const mapY =
                ((event.clientY - rect.top) / rect.height) * minimap.height;
              const worldX = Math.max(
                graphIndexes.minX,
                Math.min(
                  graphIndexes.maxX,
                  graphIndexes.minX +
                    (mapX - minimap.offsetX) / minimap.mapScale
                )
              );
              const worldY = Math.max(
                graphIndexes.minY,
                Math.min(
                  graphIndexes.maxY,
                  graphIndexes.minY +
                    (mapY - minimap.offsetY) / minimap.mapScale
                )
              );
              const nextPan = {
                x: canvasSize.width / 2 - worldX * scale,
                y: canvasSize.height / 2 - worldY * scale,
              };
              animateCamera(350);
              panRef.current = nextPan;
              setPan(nextPan);
              updateDotGridCamera(nextPan, scale);
            }}
          >
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${minimap.width} ${minimap.height}`}
              className="h-full w-full"
            >
              {edges.map((edge) => {
                const source = graphIndexes.nodeMap.get(edge.source_id);
                const target = graphIndexes.nodeMap.get(edge.target_id);
                if (!source || !target) return null;
                return (
                  <line
                    key={`${edge.source_id}-${edge.target_id}`}
                    x1={minimap.mapX(source.pos_x + nodeWidth / 2)}
                    y1={minimap.mapY(source.pos_y + nodeHeight / 2)}
                    x2={minimap.mapX(target.pos_x + nodeWidth / 2)}
                    y2={minimap.mapY(target.pos_y + nodeHeight / 2)}
                    stroke="var(--color-edge-muted)"
                    strokeWidth="1.5"
                  />
                );
              })}
              {displayNodes.map((node) => (
                <rect
                  key={node.id}
                  x={minimap.mapX(node.pos_x)}
                  y={minimap.mapY(node.pos_y)}
                  width={Math.max(2, nodeWidth * minimap.mapScale)}
                  height={Math.max(2, nodeHeight * minimap.mapScale)}
                  rx="1"
                  fill="var(--color-accent)"
                />
              ))}
              <rect
                x={minimap.bounds.left}
                y={minimap.bounds.top}
                width={Math.max(3, minimap.bounds.right - minimap.bounds.left)}
                height={Math.max(
                  3,
                  minimap.bounds.bottom - minimap.bounds.top
                )}
                fill="var(--color-accent-soft)"
                fillOpacity="0.35"
                stroke="var(--color-accent)"
                strokeWidth="1.5"
              />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}





