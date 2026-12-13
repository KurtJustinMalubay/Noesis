import type { CurriculumTreeNode } from "../types/domain";

const FALLBACK_SECTION_LABELS = [
  "Core Foundations",
  "Systems & Engineering",
  "Applied & Electives",
  "Advanced & Special Topics",
];

export function getCurriculumSectionLabels(
  nodes: CurriculumTreeNode[],
  layerByNode?: ReadonlyMap<string, number>
): ReadonlyMap<number, string> {
  const labels = new Map<number, string>();
  for (const node of nodes) {
    const layerIndex = layerByNode?.get(node.id) ?? node.layer_index;
    if (labels.has(layerIndex)) continue;
    labels.set(
      layerIndex,
      node.group_title.trim() ||
        FALLBACK_SECTION_LABELS[layerIndex] ||
        `Semester ${layerIndex + 1}`
    );
  }
  return labels;
}
