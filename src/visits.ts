// The places someone looked at in a repository, for going back and forward.
import type { Commit, ComparisonTarget, FileSelection } from './types';

/** What is on screen: part of the history, and the commit or file opened from it. */
export interface Place {
  reference: string;
  historyFile: string;
  /** How much history was read, so a commit further down can be found again. */
  loaded: number;
  commit: string | null;
  comparing: ComparisonTarget | null;
  file: FileSelection | null;
  blame: { file: string; oid?: string } | null;
}
/** A commit to scroll to, once another list than `stale` is on screen. */
export interface Reveal {
  oid: string;
  stale?: Commit[];
}
export interface Trail {
  places: Place[];
  /** Where the user is in it; -1 while it is empty. */
  at: number;
}

const MOST = 50;
export const emptyTrail: Trail = { places: [], at: -1 };

/** Identifies a place, whatever happened to its file's status or line counts since. */
export const placeKey = ({ reference, historyFile, commit, comparing, file, blame }: Place) =>
  JSON.stringify([
    reference,
    historyFile,
    commit,
    comparing && [comparing.base, comparing.head, !!comparing.direct],
    file && [file.file.path, file.source, file.oid],
    blame && [blame.file, blame.oid],
  ]);

/** Add a place after the current one, which drops those that were ahead. */
export function record(trail: Trail, place: Place): Trail {
  const current = trail.places[trail.at];
  if (current && placeKey(current) === placeKey(place)) return trail;
  const places = [...trail.places.slice(0, trail.at + 1), place].slice(-MOST);
  return { places, at: places.length - 1 };
}

/** The nearest place in a direction that still exists and looks different, or -1. */
export function step(trail: Trail, by: 1 | -1, usable: (place: Place) => boolean): number {
  const current = trail.places[trail.at];
  if (!current) return -1;
  for (let at = trail.at + by; trail.places[at]; at += by)
    if (usable(trail.places[at]) && placeKey(trail.places[at]) !== placeKey(current)) return at;
  return -1;
}
