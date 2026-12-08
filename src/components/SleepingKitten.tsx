/**
 * Generated GitKitten artwork; breathing, the ear that twitches on hover and sleep marks
 * stay in CSS. `settling` drops it into place, for a working tree that just became clean.
 */
export function SleepingKitten({
  width = 112,
  settling = false,
}: {
  width?: number;
  settling?: boolean;
}) {
  return (
    <span className="sleeping-kitten" style={{ width }} aria-hidden="true">
      <span className={`kitten-body${settling ? ' settling' : ''}`}>
        <span className="kitten-ear" />
        <img
          src="/brand/gitkitten-sleeping.png"
          width="672"
          height="448"
          alt=""
          draggable={false}
        />
      </span>
      <span className="kitten-z">z</span>
      <span className="kitten-z">z</span>
      <span className="kitten-z">z</span>
    </span>
  );
}
