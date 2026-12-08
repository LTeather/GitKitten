/**
 * Generated GitKitten artwork; breathing, the ear that twitches on hover and sleep marks
 * stay in CSS. `mood` plays once: `settling` drops it into place in a working tree that just
 * became clean, and with `waking` it stretches and leaves as changes arrive.
 */
export function SleepingKitten({
  width = 112,
  mood,
}: {
  width?: number;
  mood?: 'settling' | 'waking';
}) {
  return (
    <span className="sleeping-kitten" style={{ width }} aria-hidden="true">
      <span className={`kitten-body${mood ? ` ${mood}` : ''}`}>
        <span className="kitten-ear" />
        <img
          src="/brand/gitkitten-sleeping.png"
          width="672"
          height="448"
          alt=""
          draggable={false}
        />
      </span>
      {mood !== 'waking' && (
        <>
          <span className="kitten-z">z</span>
          <span className="kitten-z">z</span>
          <span className="kitten-z">z</span>
        </>
      )}
    </span>
  );
}
