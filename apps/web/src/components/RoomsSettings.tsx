import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { BedDouble, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { LoadError, StaleNotice } from "./States";
import { Button } from "./ui/button";
import { ConfirmDialog, Dialog } from "./ui/dialog";
import { Checkbox, Field } from "./ui/field";
import { Input, Select } from "./ui/input";
import { CenteredSpinner, Spinner } from "./ui/spinner";
import { AMENITIES } from "../lib/amenities";
import {
  useAddRoomTypePhoto,
  useCreateRoom,
  useCreateRoomType,
  useDeleteRoom,
  useDeleteRoomTypePhoto,
  useRatePlans,
  useRooms,
  useRoomTypes,
  useRoomTypePhotos,
  useUpdateRoom,
  useUpdateRoomType,
} from "../lib/setup";
import { photoToJpeg } from "../lib/image";
import { cn } from "../lib/utils";
import type { Room, RoomType } from "../types";

const STATUS_LABEL: Record<string, string> = {
  available: "Available",
  maintenance: "Maintenance",
  out_of_order: "Out of order",
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const byNumber = (a: Room, b: Room) =>
  a.room_number.localeCompare(b.room_number, undefined, { numeric: true });

type RoomForm = { room: Room } | { typeId: string };

// Room types with their rooms. A hotel sets these up once and rarely comes
// back, so the whole property fits on a screen or two instead of a row each.
export function RoomsSettings() {
  const rooms = useRooms();
  const roomTypes = useRoomTypes();
  const ratePlans = useRatePlans();
  const [roomForm, setRoomForm] = useState<RoomForm | null>(null);
  const [typeForm, setTypeForm] = useState<RoomType | "new" | null>(null);

  const types = roomTypes.data;
  const all = rooms.data;

  if (roomTypes.isLoading || rooms.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <CenteredSpinner label="Loading rooms…" />
      </div>
    );
  }
  const retry = () => {
    void roomTypes.refetch();
    void rooms.refetch();
  };
  const retrying = roomTypes.isFetching || rooms.isFetching;
  if (!types || !all) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadError
          title="Couldn't load rooms"
          body="Check your connection and try again."
          onRetry={retry}
          retrying={retrying}
        />
      </div>
    );
  }

  return (
    <>
      {(roomTypes.isError || rooms.isError) && (
        <div className="px-4 pt-3">
          <StaleNotice
            updatedAt={Math.min(roomTypes.dataUpdatedAt, rooms.dataUpdatedAt)}
            onRetry={retry}
            retrying={retrying}
          />
        </div>
      )}

      {types.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 p-8 text-center">
          <BedDouble className="mb-2 h-8 w-8 text-muted-foreground" />
          <p className="font-medium">Start with a room type</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            For example “Standard Double”. Then add the rooms you have of that
            type.
          </p>
          <Button
            className="mt-3"
            data-onboarding="add-room-type"
            onClick={() => setTypeForm("new")}>
            <Plus className="h-4 w-4" />
            Add room type
          </Button>
        </div>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-[#f8f9fb] px-4 py-2.5 sm:px-6">
            <p className="text-xs text-muted-foreground">
              {plural(types.length, "room type")}, {plural(all.length, "room")}
            </p>
            <Button
              size="sm"
              data-onboarding="add-room-type"
              onClick={() => setTypeForm("new")}
            >
              <Plus className="h-4 w-4" />
              Add room type
            </Button>
          </div>
          <ul className="setup-button-space min-h-0 flex-1 overflow-y-auto">
            {types.map((t) => (
              <TypeRow
                key={t.id}
                type={t}
                rooms={all.filter((r) => r.room_type_id === t.id).sort(byNumber)}
                noRate={
                  !!ratePlans.data &&
                  !ratePlans.data.some((p) => p.room_type_id === t.id)
                }
                onEditType={() => setTypeForm(t)}
                onEditRoom={(room) => setRoomForm({ room })}
                onAddRoom={() => setRoomForm({ typeId: t.id })}
              />
            ))}
          </ul>
        </>
      )}

      {roomForm && (
        <RoomFormDialog
          room={"room" in roomForm ? roomForm.room : null}
          initialTypeId={
            "room" in roomForm ? roomForm.room.room_type_id : roomForm.typeId
          }
          types={types}
          onClose={() => setRoomForm(null)}
        />
      )}
      {typeForm && (
        <RoomTypeDialog
          initial={typeForm === "new" ? null : typeForm}
          onClose={() => setTypeForm(null)}
        />
      )}
    </>
  );
}

function TypeRow({
  type,
  rooms,
  noRate,
  onEditType,
  onEditRoom,
  onAddRoom,
}: {
  type: RoomType;
  rooms: Room[];
  noRate: boolean;
  onEditType: () => void;
  onEditRoom: (room: Room) => void;
  onAddRoom: () => void;
}) {
  const chip =
    "inline-flex h-10 min-w-[3.25rem] items-center justify-center gap-1 rounded-lg px-2.5 text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8";
  return (
    <li className="grid gap-3 border-b border-border px-4 py-4 text-sm sm:px-6 lg:grid-cols-[16rem_minmax(0,1fr)_auto] lg:gap-6">
      {/* On a phone the button sits beside the name; from lg it ends the row. */}
      <div className="flex items-start justify-between gap-3 lg:contents">
        <div className="min-w-0">
          <h3 className="font-semibold">{type.name}</h3>
          <p className="mt-0.5 text-muted-foreground">
            Sleeps {type.max_occupancy}, {plural(rooms.length, "room")}
          </p>
          {noRate && (
            <p className="mt-0.5 text-amber-800">
              No price yet.{" "}
              <Link
                to="/settings#rates"
                className="font-medium underline underline-offset-2"
              >
                Add a rate
              </Link>
            </p>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={onEditType}
          aria-label={`Edit ${type.name}`}
          className="shrink-0 lg:order-last"
        >
          Edit details
        </Button>
      </div>
      <div className="flex flex-wrap content-start gap-1.5">
        {rooms.map((r) => {
          const blocked = r.status === "maintenance" || r.status === "out_of_order";
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onEditRoom(r)}
              aria-label={`Edit room ${r.room_number}${blocked ? `, ${STATUS_LABEL[r.status].toLowerCase()}` : ""}`}
              className={cn(
                chip,
                "font-medium",
                blocked
                  ? "bg-amber-50 text-amber-900 hover:bg-amber-100"
                  : "bg-muted hover:bg-slate-200",
              )}
            >
              {r.room_number}
              {blocked && (
                <span className="font-normal">{STATUS_LABEL[r.status]}</span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onAddRoom}
          data-onboarding="add-room"
          aria-label={`Add room to ${type.name}`}
          className={cn(
            chip,
            "border border-dashed border-input font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <Plus className="h-3.5 w-3.5" />
          Add room
        </button>
      </div>
    </li>
  );
}

// Add a room type, or edit one. Photos need a saved type, so a new one stays
// open after saving to add them.
function RoomTypeDialog({
  initial,
  onClose,
}: {
  initial: RoomType | null;
  onClose: () => void;
}) {
  const [type, setType] = useState(initial);
  const justCreated = !initial && !!type;
  const [name, setName] = useState(type?.name ?? "");
  const [maxOccupancy, setMaxOccupancy] = useState(
    String(type?.max_occupancy ?? 2),
  );
  const [description, setDescription] = useState(type?.description ?? "");
  const [amenities, setAmenities] = useState<Set<string>>(
    () => new Set(type?.amenities ?? []),
  );
  const [error, setError] = useState<string | null>(null);

  const create = useCreateRoomType();
  const update = useUpdateRoomType();
  const pending = create.isPending || update.isPending;

  const toggle = (key: string) =>
    setAmenities((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const sleeps = Number(maxOccupancy);
    if (!name.trim()) return setError("Enter a name.");
    if (!Number.isInteger(sleeps) || sleeps < 1)
      return setError("Enter how many people it sleeps, 1 or more.");
    setError(null);
    const input = {
      name: name.trim(),
      maxOccupancy: sleeps,
      description: description.trim() || undefined,
      amenities: [...amenities],
    };
    const onError = (err: Error) => setError(`Couldn't save: ${err.message}`);
    if (type) {
      update.mutate({ id: type.id, ...input }, { onSuccess: onClose, onError });
    } else {
      create.mutate(input, { onSuccess: setType, onError });
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={type ? type.name : "Add room type"}
      description={
        justCreated
          ? "Saved. Add photos now, or close and do it later."
          : "Guests see this on your booking page."
      }
      className="sm:max-w-2xl"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {justCreated ? "Close" : "Cancel"}
          </Button>
          <Button type="submit" form="type-form" disabled={pending}>
            {pending && <Spinner />}
            {type ? "Save changes" : "Add room type"}
          </Button>
        </>
      }
    >
      <form id="type-form" onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field label="Name" htmlFor="rt-name">
            <Input
              id="rt-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Standard Double"
            />
          </Field>
          <Field label="Sleeps" htmlFor="rt-occ">
            <Input
              id="rt-occ"
              type="number"
              min={1}
              value={maxOccupancy}
              onChange={(e) => setMaxOccupancy(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Description" htmlFor="rt-desc">
          <textarea
            id="rt-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="A few lines about the room"
            className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Amenities</legend>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-2 sm:grid-cols-3">
            {AMENITIES.map((a) => (
              <Checkbox
                key={a.key}
                id={`am-${a.key}`}
                checked={amenities.has(a.key)}
                onChange={() => toggle(a.key)}
                label={a.label}
              />
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
      {type && <Photos typeId={type.id} />}
    </Dialog>
  );
}

// Sharp in the booking page's largest view, small enough to load fast.
const ROOM_PHOTO_MAX_SIDE = 1600;

function Photos({ typeId }: { typeId: string }) {
  const photos = useRoomTypePhotos(typeId);
  const add = useAddRoomTypePhoto(typeId);
  const remove = useDeleteRoomTypePhoto(typeId);
  const [error, setError] = useState<string | null>(null);

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (!file) return;
    setError(null);
    try {
      const photo = await photoToJpeg(file, ROOM_PHOTO_MAX_SIDE);
      add.mutate(photo, {
        onError: (err) => setError(`Couldn't add the photo: ${err.message}`),
      });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="mt-5 space-y-3 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium">Photos</div>
          <p className="text-xs text-muted-foreground">
            Added and removed right away.
          </p>
        </div>
        <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-ring hover:bg-accent">
          {add.isPending ? <Spinner /> : <ImagePlus className="h-4 w-4" />}
          Add photo
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => void onPick(e)}
            disabled={add.isPending}
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {photos.isLoading ? (
        <Spinner />
      ) : !photos.data ? (
        <p className="text-sm text-destructive">Couldn't load the photos.</p>
      ) : photos.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No photos yet.</p>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.data.map((p, i) => (
            <div
              key={p.id}
              className="relative aspect-square overflow-hidden rounded-lg border border-border"
            >
              <img
                src={p.data_url}
                alt={`Photo ${i + 1}`}
                className="h-full w-full object-cover"
              />
              {/* Always visible: there is no hover on a phone. */}
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => {
                  setError(null);
                  remove.mutate(p.id, {
                    onError: (err) =>
                      setError(`Couldn't remove the photo: ${err.message}`),
                  });
                }}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-neutral-900/70 text-white hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RoomFormDialog({
  room,
  initialTypeId,
  types,
  onClose,
}: {
  room: Room | null;
  initialTypeId: string;
  types: RoomType[];
  onClose: () => void;
}) {
  const [roomTypeId, setRoomTypeId] = useState(initialTypeId);
  const [roomNumber, setRoomNumber] = useState(room?.room_number ?? "");
  const [floor, setFloor] = useState(
    room?.floor != null ? String(room.floor) : "",
  );
  const [status, setStatus] = useState(room?.status ?? "available");
  const [confirming, setConfirming] = useState(false);

  const create = useCreateRoom();
  const update = useUpdateRoom();
  const remove = useDeleteRoom();
  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const base = { roomTypeId, roomNumber: roomNumber.trim(), status };
    if (room) {
      update.mutate(
        { id: room.id, ...base, floor: floor === "" ? null : Number(floor) },
        { onSuccess: onClose },
      );
    } else {
      create.mutate(
        { ...base, floor: floor === "" ? undefined : Number(floor) },
        { onSuccess: onClose },
      );
    }
  }

  if (room && confirming) {
    return (
      <ConfirmDialog
        open
        onClose={() => {
          remove.reset();
          setConfirming(false);
        }}
        title={`Delete room ${room.room_number}?`}
        description="This can't be undone. A room that has ever been booked can't be deleted."
        loading={remove.isPending}
        error={remove.error?.message}
        onConfirm={() => remove.mutate(room.id, { onSuccess: onClose })}
      />
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={room ? `Room ${room.room_number}` : "Add room"}
      footer={
        <>
          {room && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirming(true)}
              className="mr-auto text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="room-form"
            disabled={pending || !roomNumber.trim()}
          >
            {pending && <Spinner />}
            {room ? "Save changes" : "Add room"}
          </Button>
        </>
      }
    >
      <form id="room-form" onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Room number" htmlFor="room-number">
            <Input
              id="room-number"
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              placeholder="101"
              required
            />
          </Field>
          <Field label="Floor" htmlFor="room-floor">
            <Input
              id="room-floor"
              type="number"
              step={1}
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              placeholder="1"
            />
          </Field>
        </div>
        <Field label="Room type" htmlFor="room-type">
          <Select
            id="room-type"
            value={roomTypeId}
            onChange={(e) => setRoomTypeId(e.target.value)}
          >
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" htmlFor="room-status">
          <Select
            id="room-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            Couldn't save: {error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
