import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Layers,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  PlayCircle,
  Redo2,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  CanvasLayoutMode,
  GraphEdge,
  GraphNode,
  Workspace,
} from "../types/domain";
import { canReach } from "../engine/dagTopology";
import { DEFAULT_LAYOUT_CONFIG } from "../engine/sugiyamaLayout";
import type { UserPreferences } from "../ai/keyStore";
import { stripMathMarkup } from "./ui/normalizeMathMarkdown";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";
import { ArchivedConceptsDialog } from "./ArchivedConceptsDialog";
import { toUserErrorMessage } from "../utils/errors";
import { getMotionDuration } from "../utils/motionProfile";

interface DagCanvasProps {
  nodeKind?: "concept" | "subject";
  showArchiveControls?: boolean;
  showHistoryControls?: boolean;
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
  quizNodeIds: Set<string>;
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

export function DagCanvas({
  nodeKind = "concept",
  showArchiveControls = true,
  showHistoryControls = true,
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
  quizNodeIds,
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
  const pointerDownClientRef = useRef<{ x: number; y: number; isBackground: boolean } | null>(null);
  const [pan, setPan] = useState({ x: 450, y: 80 });
  const [scale, setScale] = useState(1);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [cameraDuration, setCameraDuration] = useState<number | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [positionOverrides, setPositionOverrides] = useState(
    () => new Map<string, { x: number; y: number }>()
  );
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

  useEffect(() => {
    const mobileViewport = window.matchMedia("(max-width: 760px)");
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
      setCanvasSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!selectedEdge) return;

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
  }, [selectedEdge]);

  const updateDotGridCamera = (
    nextPan: { x: number; y: number },
    nextScale: number
  ) => {
    const dotGrid = dotGridRef.current;
    if (!dotGrid || !showDots) return;
    const gridSize = 24 * nextScale;
    const offset = (value: number) =>
      ((value % gridSize) + gridSize) % gridSize;
    dotGrid.style.backgroundSize = `${gridSize}px ${gridSize}px`;
    dotGrid.style.transform = `translate3d(${offset(nextPan.x)}px, ${offset(nextPan.y)}px, 0)`;
  };
  const applyCameraToDom = (
    nextPan: { x: number; y: number },
    nextScale: number
  ) => {
    if (graphTrackRef.current) {
      graphTrackRef.current.style.transform =
        `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextScale})`;
    }
    updateDotGridCamera(nextPan, nextScale);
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
  const scheduleCameraStateCommit = () => {
    if (cameraCommitTimer.current !== null) {
      window.clearTimeout(cameraCommitTimer.current);
    }
    cameraCommitTimer.current = window.setTimeout(() => {
      cameraCommitTimer.current = null;
      setPan(panRef.current);
      setScale(scaleRef.current);
    }, 120);
  };
  const commitCameraState = () => {
    if (cameraCommitTimer.current !== null) {
      window.clearTimeout(cameraCommitTimer.current);
      cameraCommitTimer.current = null;
    }
    setPan(panRef.current);
    setScale(scaleRef.current);
  };
  const displayNodes = useMemo(
    () =>
      nodes.map((node) => {
        const override = positionOverrides.get(node.id);
        return override
          ? { ...node, pos_x: override.x, pos_y: override.y }
          : node;
      }),
    [nodes, positionOverrides]
  );
  const layoutKey = useMemo(
    () =>
      nodes
        .map((node) => `${node.id}:${node.pos_x}:${node.pos_y}`)
        .join(":"),
    [nodes]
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
    }
    for (const edge of edges) {
      parents.get(edge.target_id)?.push(edge.source_id);
      children.get(edge.source_id)?.push(edge.target_id);
      prerequisiteCounts.set(
        edge.target_id,
        (prerequisiteCounts.get(edge.target_id) ?? 0) + 1
      );
    }

    return {
      nodeMap,
      parents,
      children,
      prerequisiteCounts,
      layerIndices: Array.from(layerSet).sort((a, b) => a - b),
      minX,
      minY,
      maxX,
      maxY,
    };
  }, [displayNodes, edges, nodeWidth, nodeHeight]);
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
            !edges.some(
              (edge) =>
                edge.source_id === sourceId && edge.target_id === node.id
            )
        )
        .map((node) => node.id)
    );
  }, [connection?.sourceId, displayNodes, edges]);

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
      window.clearTimeout(cameraTimer.current);
    }
    const motionDuration = getMotionDuration(duration);
    setCameraDuration(motionDuration);
    cameraTimer.current = window.setTimeout(() => {
      setCameraDuration(null);
      cameraTimer.current = null;
    }, motionDuration);
  };

  const stopCameraAnimation = () => {
    if (cameraTimer.current !== null) {
      window.clearTimeout(cameraTimer.current);
      cameraTimer.current = null;
    }
    setCameraDuration(null);
  };

  const fitGraph = () => {
    animateCamera(300);
    const rect = containerRef.current?.getBoundingClientRect();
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
    const nextScale = Math.min(
      1.35,
      (width - 100) / graphWidth,
      (height - 140) / graphHeight
    );
    const boundedScale = Math.max(0.35, nextScale);
    const nextPan = {
      x:
        (width - graphWidth * boundedScale) / 2 -
        graphIndexes.minX * boundedScale,
      y: 58 - graphIndexes.minY * boundedScale,
    };
    panRef.current = nextPan;
    scaleRef.current = boundedScale;
    setScale(boundedScale);
    setPan(nextPan);
  };

  useEffect(() => {
    const shouldFit =
      lastViewRef.current.workspaceId !== workspaceId ||
      lastViewRef.current.layoutMode === null ||
      lastViewRef.current.layoutMode !== layoutMode ||
      (layoutMode === "auto" &&
        lastViewRef.current.layoutKey !== layoutKey);
    lastViewRef.current = { workspaceId, layoutKey, layoutMode };
    if (shouldFit) fitGraph();
  }, [layoutKey, layoutMode, workspaceId]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(fitGraph);
    return () => window.cancelAnimationFrame(frame);
  }, [isNativeFullscreen]);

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
      if (layoutTimer.current !== null) window.clearTimeout(layoutTimer.current);
      if (invalidTargetTimer.current !== null) {
        window.clearTimeout(invalidTargetTimer.current);
      }
    },
    []
  );

  const startPan = (e: React.PointerEvent) => {
    stopCameraAnimation();
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOrigin.current = {
      x: e.clientX - panRef.current.x,
      y: e.clientY - panRef.current.y,
    };
  };

  const handlePointerDownCapture = (e: React.PointerEvent) => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    startPan(e);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") {
      activeTouchPointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (activeTouchPointersRef.current.size === 2) {
        const points = Array.from(activeTouchPointersRef.current.values());
        const rect = containerRef.current?.getBoundingClientRect();
        const midX = (points[0].x + points[1].x) / 2 - (rect?.left ?? 0);
        const midY = (points[0].y + points[1].y) / 2 - (rect?.top ?? 0);
        const distance = Math.max(
          1,
          Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
        );
        nodeDragRef.current = null;
        pointerDownClientRef.current = null;
        stopCameraAnimation();
        setIsDragging(false);
        pinchRef.current = {
          distance,
          midX,
          midY,
          scale: scaleRef.current,
          pan: { ...panRef.current },
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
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
      const rect = containerRef.current?.getBoundingClientRect();
      const midX = (points[0].x + points[1].x) / 2 - (rect?.left ?? 0);
      const midY = (points[0].y + points[1].y) / 2 - (rect?.top ?? 0);
      const distance = Math.max(
        1,
        Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
      );
      const nextScale = Math.min(
        1.6,
        Math.max(0.35, pinch.scale * (distance / pinch.distance))
      );
      const ratio = nextScale / pinch.scale;
      const nextPan = {
        x: midX - (pinch.midX - pinch.pan.x) * ratio,
        y: midY - (pinch.midY - pinch.pan.y) * ratio,
      };
      panRef.current = nextPan;
      scaleRef.current = nextScale;
      queueCameraDomUpdate(nextPan, nextScale);
      return;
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
        }
        return;
      }
    }
    if (!isDragging) return;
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
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (
      e.target instanceof Element &&
      e.target.closest("[data-canvas-popover], [data-canvas-toolbar]")
    ) {
      return;
    }
    e.preventDefault();
    if (!e.ctrlKey && Math.abs(e.deltaX) > 2) {
      stopCameraAnimation();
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
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const wheelDelta =
      e.deltaY *
      (e.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? rect.height
          : 1);
    const rawScale = scaleRef.current * Math.exp(-wheelDelta * 0.0015);
    const nextScale = Math.min(1.6, Math.max(0.35, rawScale));
    const ratio = nextScale / scaleRef.current;
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const nextPan = {
      x: cursorX - (cursorX - panRef.current.x) * ratio,
      y: cursorY - (cursorY - panRef.current.y) * ratio,
    };
    panRef.current = nextPan;
    scaleRef.current = nextScale;
    queueCameraDomUpdate(nextPan, nextScale);
    scheduleCameraStateCommit();
  };

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - panRef.current.x) / scaleRef.current,
      y: (clientY - rect.top - panRef.current.y) / scaleRef.current,
    };
  };

  const openAddEditor = (screenX: number, screenY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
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
    const rect = containerRef.current?.getBoundingClientRect();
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
      onToast("Concept title is required.");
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
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    openAddEditor(e.clientX - rect.left - 150, e.clientY - rect.top - 24);
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    node: GraphNode
  ) => {
    e.stopPropagation();
    if (layoutMode !== "free" || e.button !== 0) return;
    const drag: NodeDragState = {
      nodeId: node.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: node.pos_x,
      startY: node.pos_y,
      x: node.pos_x,
      y: node.pos_y,
      dragging: false,
    };
    nodeDragRef.current = drag;
    e.currentTarget.setPointerCapture(e.pointerId);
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
    setPositionOverrides((current) => {
      const next = new Map(current);
      next.set(nodeId, { x, y });
      return next;
    });
  };

  const clearPositionOverride = (nodeId: string) => {
    setPositionOverrides((current) => {
      if (!current.has(nodeId)) return current;
      const next = new Map(current);
      next.delete(nodeId);
      return next;
    });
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
    nodeDragRef.current = null;
    if (!drag.dragging) return;
    suppressClickNodeId.current = nodeId;
    void onMoveNode(nodeId, drag.x, drag.y)
      .catch(showError)
      .finally(() => clearPositionOverride(nodeId));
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
    nodeDragRef.current = null;
    if (drag.dragging) clearPositionOverride(nodeId);
  };

  const findInputPortTarget = (
    x: number,
    y: number,
    sourceId: string
  ): { nodeId: string; valid: boolean } | null => {
    let closest: { nodeId: string; distance: number } | null = null;
    for (const node of displayNodes) {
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
    if (!closest) return null;
    const targetId = closest.nodeId;
    const duplicate = edges.some(
      (edge) => edge.source_id === sourceId && edge.target_id === targetId
    );
    return {
      nodeId: targetId,
      valid:
        targetId !== sourceId &&
        !duplicate &&
        !canReach(edges, targetId, sourceId),
    };
  };

  const handleOutputPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    node: GraphNode
  ) => {
    e.preventDefault();
    e.stopPropagation();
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
    const target = findInputPortTarget(world.x, world.y, current.sourceId);
    const next = {
      ...current,
      x: world.x,
      y: world.y,
      targetId: target?.nodeId ?? null,
      targetIsValid: target?.valid ?? false,
    };
    connectionRef.current = next;
    setConnection(next);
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
    const current = connectionRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    connectionRef.current = null;
    setConnection(null);
    if (!current.targetId) return;

    if (current.targetId === current.sourceId) {
      onToast("Cannot connect a concept to itself.");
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
      onToast("These concepts are already connected.");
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
      !editor &&
      !openMenuNodeId &&
      !selectedEdge &&
      !confirmDeleteNode &&
      !isMoreMenuOpen &&
      !(selectedNodeId && onDeselectNode)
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
      } else if (openMenuNodeId) {
        setOpenMenuNodeId(null);
      } else if (isMoreMenuOpen) {
        setIsMoreMenuOpen(false);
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
    isMoreMenuOpen,
    onDeselectNode,
    openMenuNodeId,
    selectedEdge,
    selectedNodeId,
  ]);

  useEffect(() => {
    if (!openMenuNodeId && !editor && !isMoreMenuOpen) return;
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
  }, [editor, isMoreMenuOpen, openMenuNodeId]);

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
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleCanvasKeyDown}
      className={`relative h-full w-full touch-none overflow-hidden bg-[var(--color-canvas)] select-none outline-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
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
                backgroundSize: `${24 * scale}px ${24 * scale}px`,
                backgroundPosition: "0 0",
                inset: "-40px",
                transform: `translate3d(${
                  ((pan.x % (24 * scale)) + 24 * scale) % (24 * scale)
                }px, ${
                  ((pan.y % (24 * scale)) + 24 * scale) % (24 * scale)
                }px, 0)`,
                willChange: "transform",
              }
            : { display: "none" }
        }
      />
      <div
        ref={graphTrackRef}
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
          transformOrigin: "0 0",
          willChange: isDragging || pinchRef.current ? "transform" : "auto",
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
              className="absolute rounded-2xl border border-[var(--color-border)] bg-[var(--color-layer-backdrop)]"
              style={{
                left: graphIndexes.minX - 40,
                top: layer * layerStep - 30,
                width: graphIndexes.maxX - graphIndexes.minX + 80,
                height: nodeHeight + 60,
              }}
            >
              <span className="absolute -top-3 left-4 rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-[var(--color-muted)]">
                Layer {layer + 1}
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

            const x1 = src.pos_x + nodeWidth / 2;
            const y1 = src.pos_y + nodeHeight + 4;
            const x2 = tgt.pos_x + nodeWidth / 2;
            const y2 = tgt.pos_y - 4;
            const controlGap = Math.max(28, (y2 - y1) / 2);
            const midY =
              y1 + (y2 - y1) / 2 + ((edgeIndex % 3) - 1) * EDGE_MIDPOINT_STAGGER;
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
            const path =
              edgeRouting === "orthogonal"
                ? `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`
                : `M ${x1} ${y1} C ${x1} ${y1 + controlGap}, ${x2} ${y2 - controlGap}, ${x2} ${y2}`;

            return (
              <g
                key={`${edge.source_id}-${edge.target_id}`}
                opacity={
                  selectedEdge
                    ? isSelected
                      ? 1
                      : 0.1
                    : inLineage
                      ? 0.82
                      : 0.12
                }
              >
                <path
                  d={path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="16"
                  role="button"
                  tabIndex={0}
                  aria-label={`Select prerequisite connection from ${src.title} to ${tgt.title}`}
                  aria-keyshortcuts="Enter Space"
                  className="pointer-events-auto cursor-pointer outline-none focus:outline-none focus-visible:outline-none"
                  style={{ pointerEvents: "stroke" }}
                  onFocus={() =>
                    setSelectedEdge({
                      sourceId: edge.source_id,
                      targetId: edge.target_id,
                    })
                  }
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    containerRef.current?.focus();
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
                  d={`M ${x1} ${y1} C ${x1} ${y1 + 36}, ${connection.x} ${connection.y - 36}, ${connection.x} ${connection.y}`}
                  fill="none"
                  stroke={connection.targetId && !connection.targetIsValid ? "#dc4e4e" : "var(--color-accent)"}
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
                className="pointer-events-auto absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-md transition-colors hover:bg-rose-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500"
                style={{ left: x, top: y }}
                title="Disconnect prerequisite"
                aria-label={`Disconnect prerequisite from ${source.title} to ${target.title}`}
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
          const nodeConnections = edges.filter(
            (edge) =>
              edge.source_id === node.id || edge.target_id === node.id
          );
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
          const dragTransition = isAnimatingLayout
            ? "left 350ms cubic-bezier(0.22, 1, 0.36, 1), top 350ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "none";

          return (
            <div
              key={node.id}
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
                left: node.pos_x,
                top: node.pos_y,
                width: nodeWidth,
                height: nodeHeight,
                zIndex: isSelected || openMenuNodeId === node.id ? 20 : 1,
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
              } ${
                isSelected ? "z-10" : ""
              }`}
            >
              <button
                type="button"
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
                className={`relative flex h-full w-full flex-col justify-between overflow-hidden rounded-xl border text-left shadow-[var(--shadow-card)] transition-[transform,opacity] duration-150 ease-[var(--ease-snap)] ${stateStyle} ${
                  layoutMode === "free"
                    ? "cursor-move active:cursor-grabbing"
                    : isLocked && nodeKind !== "subject"
                      ? "cursor-not-allowed"
                      : "cursor-pointer hover:-translate-y-0.5"
                } ${
                  nodeDensity === "compact" ? "px-2.5 py-1.5" : "px-3.5 py-2.5"
                } ${
                  isSelected
                    ? "ring-2 ring-[var(--color-accent)] ring-offset-2 ring-offset-[var(--color-canvas)]"
                    : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2 pr-5">
                  <div className="min-w-0">
                    <span
                      className={`block line-clamp-2 font-semibold leading-[1.25] ${
                        nodeDensity === "compact" ? "text-[10px]" : "text-[11px]"
                      }`}
                    >
                      {node.title}
                    </span>
                    {node.summary_hint && (
                      <div className="mt-1 line-clamp-2 text-[9px] leading-3 text-[var(--color-muted)]">
                        {stripMathMarkup(node.summary_hint)}
                      </div>
                    )}
                  </div>
                  <span className={`mt-0.5 shrink-0 ${stateIcon}`}>
                    {nodeKind === "subject" ? (
                      node.is_hydrated ? (
                        <CheckCircle2
                          className="h-4 w-4 text-[var(--color-success)]"
                          aria-label="Study space created"
                        />
                      ) : (
                        <Layers className="h-4 w-4" />
                      )
                    ) : isMastered ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : isLocked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : isInProgress ? (
                      <Sparkles className="h-4 w-4" />
                    ) : (
                      <PlayCircle className="h-4 w-4" />
                    )}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[9px] font-medium">
                  {nodeKind === "subject" && node.is_hydrated ? (
                    <span
                      className="inline-flex min-w-0 items-center gap-1 truncate rounded-full border border-[var(--color-border)] bg-[var(--color-success-soft)] px-1.5 py-0.5 text-[8px] font-semibold text-[var(--color-success)]"
                      aria-label="Study space created for this subject"
                      title="This subject already has a study space"
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">Study space created</span>
                    </span>
                  ) : (
                    <span className="truncate text-[var(--color-muted)]">
                      {progressLabel}
                    </span>
                  )}
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono ${
                      node.in_degree_unmastered > 0
                        ? "bg-[var(--color-warning-soft)] text-[var(--color-warning)]"
                        : "bg-[var(--color-success-soft)] text-[var(--color-success)]"
                    }`}
                  >
                    {isLocked && node.in_degree_unmastered > 0
                      ? `${node.in_degree_unmastered} to unlock`
                      : rootTag}
                  </span>
                </div>
                <span
                  className={`absolute inset-x-0 bottom-0 h-[2px] ${
                    isMastered
                      ? "bg-[var(--color-success)]"
                      : isInProgress
                        ? "bg-[var(--node-progress-accent)]"
                        : isLocked
                          ? "bg-[var(--color-edge-muted)]"
                          : "bg-[var(--color-accent)]"
                  }`}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                data-node-menu-trigger
                aria-label={`${node.title} options`}
                title="Concept options"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  openMenu(node.id);
                }}
                className={`touch-reveal pointer-events-auto absolute right-1 top-1 z-30 rounded-md bg-[var(--color-panel)] p-1 text-[var(--color-muted)] shadow-sm transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus:opacity-100 group-hover:opacity-100 ${
                  isSelected ? "opacity-100" : "opacity-0"
                }`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                aria-label={`${node.title} prerequisite input`}
                title="Prerequisite input"
                onPointerDown={(e) => e.stopPropagation()}
                className={`canvas-connection-port pointer-events-auto absolute -top-[5px] left-1/2 z-20 h-[10px] w-[10px] -translate-x-1/2 rounded-full border-2 shadow-sm transition ${
                  hasInvalidInputConnection || invalidTargetId === node.id
                    ? "bg-red-500 ring-4 ring-red-200"
                    : hasInputConnection
                      ? "bg-emerald-500 ring-4 ring-emerald-200"
                      : canConnectToNode
                        ? "z-30 scale-150 bg-sky-500 ring-4 ring-sky-200 shadow-lg"
                        : inputPortColor
                }`}
                style={{ borderColor: "var(--color-panel)" }}
              />

              <button
                type="button"
                aria-label={`${node.title} prerequisite output`}
                title="Drag to connect a prerequisite"
                onPointerDown={(e) => handleOutputPointerDown(e, node)}
                onPointerMove={handleOutputPointerMove}
                onPointerUp={handleOutputPointerUp}
                onPointerCancel={handleOutputPointerCancel}
                className={`canvas-connection-port touch-none pointer-events-auto absolute -bottom-[5px] left-1/2 z-20 h-[10px] w-[10px] -translate-x-1/2 rounded-full border-2 shadow-sm transition hover:scale-150 ${
                  isMastered
                    ? "bg-[var(--color-success)]"
                    : isInProgress
                      ? "bg-[var(--node-progress-accent)]"
                      : isLocked
                        ? "bg-[var(--color-edge-muted)]"
                        : "bg-[var(--color-accent)]"
                }`}
                style={{ borderColor: "var(--color-panel)" }}
              />

              {openMenuNodeId === node.id && (
                <div
                  data-canvas-popover
                  onPointerDown={(e) => e.stopPropagation()}
                  className="pointer-events-auto absolute right-0 top-7 z-40 max-h-[60vh] w-52 overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-1 shadow-xl"
                >
                  <button
                    type="button"
                    onClick={() => openEditEditor(node)}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[11px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Concept
                  </button>
                  {nodeConnections.length > 0 && (
                    <div className="my-1 border-t border-[var(--color-border)] pt-1">
                      <p className="px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-[var(--color-muted)]">
                        Connections
                      </p>
                      {nodeConnections.map((edge) => {
                        const isPrerequisite = edge.target_id === node.id;
                        const otherNode = graphIndexes.nodeMap.get(
                          isPrerequisite ? edge.source_id : edge.target_id
                        );
                        if (!otherNode) return null;
                        const relation = isPrerequisite
                          ? "prerequisite"
                          : "dependent";
                        return (
                          <button
                            key={`${edge.source_id}-${edge.target_id}`}
                            type="button"
                            aria-label={`Disconnect ${relation} ${otherNode.title}`}
                            title={`Disconnect ${relation}: ${otherNode.title}`}
                            onClick={() => {
                              setOpenMenuNodeId(null);
                              setSelectedEdge(null);
                              void runCanvasAction(() =>
                                onDisconnectNodes(
                                  edge.source_id,
                                  edge.target_id
                                )
                              );
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[10px] text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
                          >
                            <X
                              className="h-3 w-3 shrink-0 text-[var(--color-muted)]"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block font-semibold">
                                Disconnect {relation}
                              </span>
                              <span className="block truncate text-[9px] text-[var(--color-muted)]">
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
                      setConfirmDeleteNode(node);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[11px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    {nodeKind === "subject" ? "Remove Subject" : "Archive Concept"}
                  </button>
                </div>
              )}
              {isSelected && renderSelectedNodeActions && (
                <div
                  data-canvas-toolbar
                  aria-label={`${node.title} actions`}
                  onPointerDown={(event) => event.stopPropagation()}
                  className={`pointer-events-auto absolute left-1/2 z-40 -translate-x-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-2 shadow-[var(--shadow-popover)] backdrop-blur ${
                    pan.y + (node.pos_y + nodeHeight) * scale >
                    canvasSize.height - 96
                      ? "bottom-[calc(100%+10px)]"
                      : "top-[calc(100%+10px)]"
                  }`}
                >
                  {renderSelectedNodeActions(node)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {editor && (
        <form
          data-canvas-popover
          onSubmit={(e) => void handleEditorSubmit(e)}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute z-40 max-h-[calc(100%_-_5rem)] w-[320px] max-w-[calc(100%_-_2rem)] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 text-[var(--color-ink)] shadow-2xl"
          style={{ left: editor.left, top: editor.top }}
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold">
              {editor.mode === "add"
                ? `Add ${nodeKind} node`
                : `Edit ${nodeKind}`}
            </h2>
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="rounded-md p-1 text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
              aria-label={`Close ${nodeKind} editor`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {nodeKind === "subject" &&
            editor.mode === "add" &&
            onAddExistingWorkspace && (
              <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-[var(--color-canvas)] p-1">
                <button
                  type="button"
                  onClick={() => setIsAddingExistingWorkspace(false)}
                  aria-pressed={!isAddingExistingWorkspace}
                  className={`rounded-md px-2 py-1.5 text-[10px] font-semibold ${
                    !isAddingExistingWorkspace
                      ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
                      : "text-[var(--color-muted)]"
                  }`}
                >
                  New subject
                </button>
                <button
                  type="button"
                  disabled={existingWorkspaces.length === 0}
                  onClick={() => setIsAddingExistingWorkspace(true)}
                  aria-pressed={isAddingExistingWorkspace}
                  className={`rounded-md px-2 py-1.5 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                    isAddingExistingWorkspace
                      ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
                      : "text-[var(--color-muted)]"
                  }`}
                >
                  Existing study space
                </button>
              </div>
            )}
          {nodeKind === "subject" &&
          editor.mode === "add" &&
          isAddingExistingWorkspace ? (
            <label className="block text-[10px] font-medium text-[var(--color-muted)]">
              Study space not yet in this map
              <select
                autoFocus
                required
                value={existingWorkspaceId}
                onChange={(event) =>
                  setExistingWorkspaceId(event.target.value)
                }
                className="mt-1.5 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-canvas)] px-2.5 py-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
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
              <label className="block text-[10px] font-medium text-[var(--color-muted)]">
                {nodeKind === "subject" ? "Subject Title" : "Concept Title"}
                <input
                  autoFocus
                  value={editorTitle}
                  onChange={(e) => setEditorTitle(e.target.value)}
                  maxLength={120}
                  required
                  className="mt-1.5 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-canvas)] px-2.5 py-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                  placeholder={
                    nodeKind === "subject"
                      ? "e.g. Data structures"
                      : "e.g. Graph traversal"
                  }
                />
              </label>
              <label className="mt-3 block text-[10px] font-medium text-[var(--color-muted)]">
                Short Summary <span className="font-normal">(optional)</span>
                <textarea
                  value={editorSummary}
                  onChange={(e) => setEditorSummary(e.target.value)}
                  maxLength={240}
                  rows={3}
                  className="mt-1.5 w-full resize-none rounded-lg border border-[var(--color-border)] bg-[var(--color-canvas)] px-2.5 py-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                  placeholder="What will students learn?"
                />
              </label>
            </>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditor(null)}
              className="rounded-lg px-3 py-2 text-[10px] font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingEditor}
              className="rounded-lg bg-[var(--color-accent-button)] px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-60"
            >
              {isSavingEditor
                ? "Saving…"
                : editor.mode === "add"
                  ? isAddingExistingWorkspace
                    ? "Add study space"
                    : `Create ${nodeKind === "subject" ? "Subject" : "Node"}`
                  : "Save Changes"}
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
              ? "This removes the subject from this curriculum map and deletes its prerequisite connections. Its linked study space will not be deleted."
              : "This removes the concept from the active graph but keeps its lesson, quiz, flashcards, worked examples, and prerequisite connections in this study space’s Archive. Restore it later or permanently delete it from Archive."
          }
          impactItems={[
            {
              label: "Dependent prerequisite edges",
              value: edges.filter(
                (edge) =>
                  edge.source_id === confirmDeleteNode.id ||
                  edge.target_id === confirmDeleteNode.id
              ).length,
            },
            {
              label: nodeKind === "subject" ? "Linked study space" : "Hydrated lesson",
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
          <div className="pointer-events-auto max-w-sm rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-6 text-center shadow-[var(--shadow-popover)] backdrop-blur">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--color-muted)]">
              {nodeKind === "subject" ? "Blank curriculum map" : "Blank study space"}
            </p>
            <h2 className="mt-2 text-base font-semibold text-[var(--color-ink)]">
              {nodeKind === "subject" ? "Add your first subject" : "Add your first concept"}
            </h2>
            <p className="mt-1.5 text-xs leading-5 text-[var(--color-muted)]">
              {nodeKind === "subject"
                ? "Add subjects and connect each prerequisite from its bottom port to the subject that depends on it."
                : "Build the map yourself. Add concepts, then connect each prerequisite from its bottom port to the concept that depends on it."}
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
              className="mt-4 rounded-lg bg-[var(--color-accent-button)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95"
            >
              {nodeKind === "subject" ? "Add first subject" : "Add first concept"}
            </button>
            <p className="mt-2 text-[10px] text-[var(--color-muted)]">
              You can also use Add Node in the canvas toolbar.
            </p>
          </div>
        </div>
      )}

      <div
        data-canvas-toolbar
        data-canvas-main-toolbar
        className={`absolute bottom-4 left-4 z-20 flex max-w-[calc(100%-2rem)] items-center transition-all duration-200 ease-out motion-reduce:transition-none ${
          isToolbarExpanded
            ? "flex-wrap gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-1.5 shadow-[var(--shadow-floating)] backdrop-blur"
            : "h-12 w-12 justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-1.5 shadow-[var(--shadow-floating)] backdrop-blur"
        }`}
        style={{
            transitionDuration: "360ms",
            transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <div
          aria-hidden={!isToolbarExpanded}
          inert={!isToolbarExpanded}
          data-canvas-primary-controls
          className={`flex min-w-0 flex-nowrap items-center gap-1.5 overflow-hidden whitespace-nowrap transition-[max-width,opacity,transform] duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            isToolbarExpanded
              ? "max-w-[1000px] translate-x-0 opacity-100"
              : "pointer-events-none max-w-0 -translate-x-2 opacity-0"
          }`}
        >
        <div
          className="flex items-center gap-1 rounded-lg bg-[var(--color-panel-subtle)] p-0.5"
        >
          {showHistoryControls && (
            <div
              data-canvas-history-controls
              className="flex items-center gap-1"
            >
              <button
                type="button"
                disabled={!canUndo}
                onClick={() => void runCanvasAction(onUndo)}
                className="tactile-control rounded-lg p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={() => void runCanvasAction(onRedo)}
                className="tactile-control rounded-lg p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <div className="mx-1 h-4 w-px bg-[var(--color-border)]" />
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              animateCamera(170);
              const nextScale = Math.min(
                1.6,
                Number((scaleRef.current + 0.15).toFixed(2))
              );
              scaleRef.current = nextScale;
              setScale(nextScale);
            }}
            className="tactile-control rounded-lg p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
            title="Zoom In"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <span className="min-w-[34px] px-1 text-center font-mono text-[10px] text-[var(--color-muted)]">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              animateCamera(170);
              const nextScale = Math.max(
                0.35,
                Number((scaleRef.current - 0.15).toFixed(2))
              );
              scaleRef.current = nextScale;
              setScale(nextScale);
            }}
            className="tactile-control rounded-lg p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
            title="Zoom Out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <div className="mx-1 h-4 w-px bg-[var(--color-border)]" />
          <button
            type="button"
            onClick={fitGraph}
            className="tactile-control flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
            title="Recenter Graph"
            aria-label="Fit graph to screen"
          >
            <Compass className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            <span data-canvas-fit-label>Fit to screen</span>
          </button>
        </div>
        <div
          data-canvas-layout-controls
          className="flex items-center gap-1"
        >
          <div className="h-5 w-px bg-[var(--color-border)]" aria-hidden="true" />
          <div className="flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => void runCanvasAction(() => onSetLayoutMode("auto"))}
              className={`rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition ${
                layoutMode === "auto"
                  ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
                  : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              }`}
            >
              Auto-Layout
            </button>
            <button
              type="button"
              onClick={() => void runCanvasAction(() => onSetLayoutMode("free"))}
              className={`rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition ${
                layoutMode === "free"
                  ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
                  : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              }`}
            >
              Free Place
            </button>
          </div>
          <div className="h-5 w-px bg-[var(--color-border)]" aria-hidden="true" />
        </div>
        <div
          data-canvas-add-controls
          className="flex items-center gap-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              const rect = containerRef.current?.getBoundingClientRect();
              openAddEditor((rect?.width ?? 900) / 2 - 150, 70);
            }}
            className="flex items-center gap-1 rounded-md bg-[var(--color-accent-button)] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--color-accent-foreground)] hover:brightness-95"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Node
          </button>
        </div>
        </div>
        <div
          data-canvas-more-menu
          className={`canvas-more-menu relative ${isToolbarExpanded ? "" : "hidden"}`}
        >
          <button
            type="button"
            onClick={() => setIsMoreMenuOpen((open) => !open)}
            aria-expanded={isMoreMenuOpen}
            aria-haspopup="menu"
            className="flex min-h-9 cursor-pointer items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-[11px] font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)] focus-visible:outline"
          >
            More
          </button>
          {isMoreMenuOpen && (
            <div
              role="menu"
              className="absolute bottom-full left-0 mb-2 flex min-w-48 flex-col gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-1.5 text-[var(--color-ink)] shadow-xl"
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
                    className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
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
                    className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40"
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
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)] ${
                    layoutMode === "auto"
                      ? "bg-[var(--color-panel-subtle)] font-semibold"
                      : ""
                  }`}
                >
                  Auto-Layout
                </button>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={layoutMode === "free"}
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    void runCanvasAction(() => onSetLayoutMode("free"));
                  }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)] ${
                    layoutMode === "free"
                      ? "bg-[var(--color-panel-subtle)] font-semibold"
                      : ""
                  }`}
                >
                  Free Place
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    const rect = containerRef.current?.getBoundingClientRect();
                    openAddEditor((rect?.width ?? 900) / 2 - 150, 70);
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)]"
                >
                  Add Node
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
                    className="rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)]"
                    title="Restore automatic positions and layer backdrops"
                  >
                    Reset to auto-layout
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      void realignGrid();
                    }}
                    className="rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)]"
                    title="Snap free-place nodes to the 16px grid"
                  >
                    Re-align to grid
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
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  title="View archived concepts"
                >
                  <Archive className="h-4 w-4" />
                  Archived concepts
                </button>
              )}
            </div>
          )}
        </div>
        <button
          data-canvas-toolbar-toggle
          type="button"
          onClick={() => setIsToolbarExpanded((expanded) => !expanded)}
          className="group/canvas-toolbar flex min-h-9 min-w-9 items-center justify-center rounded-lg text-[var(--color-muted)] motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-hover)] focus-visible:outline motion-reduce:transition-none"
          aria-expanded={isToolbarExpanded}
          aria-label={
            isToolbarExpanded ? "Collapse canvas toolbar" : "Expand canvas toolbar"
          }
          title={isToolbarExpanded ? "Collapse toolbar" : "Expand toolbar"}
        >
          {isToolbarExpanded ? (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
      <div
        data-canvas-hint
        className="absolute right-4 top-4 z-20 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-[10px] text-[var(--color-muted)] shadow-sm"
      >
        <span className="inline-flex items-center gap-1">
          <Link2 className="h-3 w-3" />
          Hover to trace lineage
        </span>
      </div>
      {minimap && !minimap.hasVisibleNodes && (
        <div
          data-canvas-toolbar
          className="absolute right-4 top-14 z-30 w-[172px] rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-2 shadow-[var(--shadow-popover)] backdrop-blur"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-[10px] font-semibold text-[var(--color-ink)]">
              Map outside view
            </span>
            <button
              type="button"
              onClick={fitGraph}
              title="Fit the full map to the screen"
              aria-label="Find and fit the full map"
              className="flex shrink-0 items-center gap-1 rounded-md bg-[var(--color-accent-soft)] px-2 py-1 text-[9px] font-semibold text-[var(--color-accent)] hover:brightness-95"
            >
              <Compass
                className="h-3 w-3"
                style={{ transform: `rotate(${minimap.direction}deg)` }}
              />
              Find
            </button>
          </div>
          <button
            type="button"
            aria-label="Navigate to a location in the map overview"
            title="Click the overview to navigate"
            className="block h-[88px] w-full overflow-hidden rounded-md border border-[var(--color-border)] bg-[var(--color-canvas)]"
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
