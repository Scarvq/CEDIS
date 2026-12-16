"use client";

import {
  type KeyboardEvent,
  useCallback,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { modeLabels } from "../journeys/networks";
import { messages } from "../i18n";
import type { PlannerStop } from "../journeys/contract";

import { indexStops, rankStops } from "../journeys/stop-ranking";
const copy = messages.operational;

export interface StopSelection {
  readonly text: string;
  readonly stop?: PlannerStop;
}

interface StopComboboxProps {
  readonly id: string;
  readonly label: string;
  readonly stops: readonly PlannerStop[];
  readonly value: StopSelection;
  readonly disabled: boolean;
  readonly error?: string;
  readonly reachable?: ReadonlySet<string>;
  readonly excluded?: string;
  readonly pending?: boolean;
  readonly onChange: (value: StopSelection) => void;
}

export function StopCombobox({
  id,
  label,
  stops,
  value,
  disabled,
  error,
  reachable,
  excluded,
  pending,
  onChange,
}: StopComboboxProps) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<PlannerStop["id"]>();
  const indexed = useMemo(() => indexStops(stops), [stops]);
  const expanded = open && !disabled;
  const query = value.stop ? "" : value.text;
  const getOptions = useCallback(
    () => rankStops(indexed, query, reachable, excluded),
    [indexed, query, reachable, excluded],
  );
  const options = useMemo(
    () => (expanded ? getOptions() : []),
    [expanded, getOptions],
  );
  // Reachability can reorder the open list while someone is using the arrow keys.
  const active = options.findIndex((stop) => stop.id === highlighted);
  const optionId = (index: number) => listId + "-" + index;

  useLayoutEffect(() => {
    if (!expanded || !list.current) return;
    if (active < 0) list.current.scrollTop = 0;
    else activeOption.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, expanded, options]);

  function close() {
    setOpen(false);
    setHighlighted(undefined);
  }

  function select(stop: PlannerStop) {
    onChange({ text: stop.name, stop });
    close();
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const items = expanded ? options : getOptions();
      if (!items.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      const start = active < 0 && step < 0 ? 0 : active;
      setHighlighted(items[(start + step + items.length) % items.length].id);
    } else if (event.key === "Escape" && expanded) {
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && expanded) {
      if (options[active]) {
        event.preventDefault();
        select(options[active]);
      } else if (!value.stop && options.length === 1) {
        event.preventDefault();
        select(options[0]);
      }
    }
  }

  return (
    <div className="stop-field planner-stop">
      <label htmlFor={id}>{label}</label>
      <div className="planner-stop__input">
        <input
          ref={input}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={expanded}
          aria-activedescendant={
            expanded && options[active] ? optionId(active) : undefined
          }
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? id + "-error" : "planner-stop-hint"}
          placeholder={copy.stopPlaceholder}
          disabled={disabled}
          value={value.text}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={(event) => {
            onChange({ text: event.currentTarget.value });
            setHighlighted(undefined);
            setOpen(true);
          }}
          onKeyDown={keyDown}
        />
        {value.text && (
          <button
            className="planner-clear"
            type="button"
            aria-label={copy.clearStop + " · " + label}
            onClick={() => {
              onChange({ text: "" });
              input.current?.focus();
              setOpen(true);
              setHighlighted(undefined);
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      <div className="planner-stop__popup" hidden={!expanded}>
        {expanded && pending && <p role="status">Načítám dostupné cíle…</p>}
        <ul
          ref={list}
          aria-busy={pending}
          id={listId}
          className="planner-stop__options"
          role="listbox"
          aria-label={label}
        >
          {expanded &&
            options.map((stop, index) => (
              <li
                key={stop.id}
                id={optionId(index)}
                ref={index === active ? activeOption : undefined}
                role="option"
                aria-selected={
                  active === index || (active < 0 && stop.id === value.stop?.id)
                }
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(stop)}
              >
                {stop.name}
                {(stop.locality || stop.modes?.length) && (
                  <small className="planner-stop__locality">
                    {[
                      stop.locality,
                      stop.modes?.map((mode) => modeLabels[mode]).join(" · "),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </li>
            ))}
        </ul>
        {expanded && !pending && options.length === 0 && (
          <p role="status">{copy.noStops}</p>
        )}
      </div>
      {error && (
        <p className="planner-field-error" id={id + "-error"}>
          {error}
        </p>
      )}
    </div>
  );
}
