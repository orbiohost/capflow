import Link from 'next/link';

// The Framity logo: a brush-stroke F and the word in white, for our dark pages. The files come from
// scripts/generate-pwa-icons.mjs; framity-dark.svg is the same for white backgrounds.
const SIZES = { mark: 15.6 / 11.5, full: 33.56 / 7.59 };

/** The F alone. className sets its height or width. */
export function BrandMark({ className = 'h-7 w-auto' }) {
  return <img src="/logo/framity-mark.svg" alt="Framity" width={Math.round(100 * SIZES.mark)} height={100} className={`shrink-0 ${className}`} />;
}

export function Brand({ href = '/', compact = false }) {
  return (
    <Link href={href} className="flex items-center shrink-0 group" aria-label="Framity">
      {compact ? <BrandMark className="h-7 w-auto" /> : (
        <img src="/logo/framity.svg" alt="Framity" width={Math.round(27 * SIZES.full)} height={27} className="h-[27px] w-auto shrink-0 transition-transform duration-300 ease-apple group-hover:scale-[1.03]" />
      )}
    </Link>
  );
}
