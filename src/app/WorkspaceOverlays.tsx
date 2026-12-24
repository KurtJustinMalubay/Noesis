import { lazy, Suspense, type ComponentProps } from "react";

const loadModals = () => import("../features/modals/components/Modals");

const Modals = lazy(() =>
  loadModals().then((module) => ({
    default: module.Modals,
  }))
);

export type WorkspaceOverlaysProps = ComponentProps<typeof Modals> & {
  hasOpenedModal: boolean;
};

export function WorkspaceOverlays({
  hasOpenedModal,
  ...props
}: WorkspaceOverlaysProps) {
  if (!hasOpenedModal && props.activeModal === "none") return null;

  return (
    <Suspense fallback={null}>
      <Modals {...props} />
    </Suspense>
  );
}
