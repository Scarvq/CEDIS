"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { messages } from "../i18n";
import type { PlannerStop } from "../journeys/contract";

const copy = messages.operational;

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("cs-CZ")
    .trim();
}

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
  readonly onChange: (value: StopSelection) => void;
}

export function StopCombobox({
  id,
  label,
  stops,
  value,
  disabled,
  error,
  onChange,
}: StopComboboxProps) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const words = value.stop ? [] : normalize(value.text).split(/\s+/);
  const options = stops.filter((stop) =>
    words.every((word) => normalize(stop.name).includes(word)),
  );
  const expanded = open && !disabled;
  const optionId = (index: number) => listId + "-" + index;

  useEffect(() => {
    if (expanded) activeOption.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, expanded]);

  function close() {
    setOpen(false);
    setActive(-1);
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
      if (!options.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(
        !expanded || active < 0
          ? step === 1
            ? 0
            : options.length - 1
          : (active + step + options.length) % options.length,
      );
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
            setActive(-1);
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
              setActive(-1);
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      <div className="planner-stop__popup" hidden={!expanded}>
        <ul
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
              </li>
            ))}
        </ul>
        {expanded && options.length === 0 && (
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
