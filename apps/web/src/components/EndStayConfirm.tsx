import { ConfirmDialog } from "./ui/dialog";
import type { ReservationRoomStatus } from "../types";

// Statuses that end a stay: worth a confirm before applying from a dropdown.
export const DESTRUCTIVE_STATUSES: ReservationRoomStatus[] = [
  "cancelled",
  "no_show",
];

export function EndStayConfirm({
  status,
  roomNumber,
  onClose,
  onConfirm,
  loading,
}: {
  // The status waiting for confirmation; null keeps the dialog closed.
  status: ReservationRoomStatus | null;
  roomNumber: string | null | undefined;
  onClose: () => void;
  onConfirm: (status: ReservationRoomStatus) => void;
  loading: boolean;
}) {
  return (
    <ConfirmDialog
      open={status !== null}
      onClose={onClose}
      onConfirm={() => {
        if (status) onConfirm(status);
        onClose();
      }}
      title={status === "no_show" ? "Mark as no-show?" : "Cancel this room?"}
      description={`This releases Room ${roomNumber ?? ""} for these dates. You can change the status back afterwards.`}
      confirmLabel={status === "no_show" ? "Mark no-show" : "Cancel room"}
      loading={loading}
    />
  );
}
