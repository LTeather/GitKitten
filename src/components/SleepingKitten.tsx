/** Generated GitKitten artwork; breathing and sleep marks stay in CSS. */
export function SleepingKitten({ width = 112 }: { width?: number }) {
  return (
    <span className="sleeping-kitten" style={{ width }} aria-hidden="true">
      <img
        className="kitten-body"
        src="/brand/gitkitten-sleeping.png"
        width="672"
        height="448"
        alt=""
        draggable={false}
      />
      <span className="kitten-z">z</span>
      <span className="kitten-z">z</span>
      <span className="kitten-z">z</span>
    </span>
  );
}
