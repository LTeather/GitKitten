import { useEffect, useState } from 'react';
import { emptyTrail, placeKey, record, step, type Place } from '../visits';

/** How long a place stays on screen to count, so running through a list leaves no trail. */
const DWELL = 400;

/** Back and forward through a repository's places; false where there is nothing to show. */
export function useVisits(
  path: string,
  place: Place,
  usable: (place: Place) => boolean,
  show: (place: Place) => void,
) {
  const [visited, setVisited] = useState({ path, trail: emptyTrail });
  const key = placeKey(place);
  useEffect(() => {
    if (!path) return;
    const timer = setTimeout(
      () =>
        setVisited((before) => {
          const known = before.path === path ? before.trail : emptyTrail;
          const trail = record(known, place);
          return trail === known ? before : { path, trail };
        }),
      DWELL,
    );
    return () => clearTimeout(timer);
    // `key` stands for the place.
  }, [path, key]);

  // Leaving a place straight away with Back still counts it, so Forward returns to it.
  const trail = record(visited.path === path ? visited.trail : emptyTrail, place);
  const go = (by: 1 | -1) => {
    const at = step(trail, by, usable);
    return (
      at >= 0 &&
      (() => {
        setVisited({ path, trail: { ...trail, at } });
        show(trail.places[at]);
      })
    );
  };
  return { back: go(-1), forward: go(1) };
}
