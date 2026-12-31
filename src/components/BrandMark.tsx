import styles from './BrandMark.module.css'

/**
 * The Goodraves mark: a G wearing headphones, on a dark tile in both themes. The same
 * drawing as public/icon.svg (scripts/generate-brand-icons.mjs).
 */
export default function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={`${styles.mark} ${className ?? ''}`} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect className={styles.tile} width="32" height="32" />
      <path className={styles.band} d="M6.9 15.2V12.2A7 7 0 0 1 13.9 5.2H18.1A7 7 0 0 1 25.1 12.2V15.2" />
      <path className={styles.cups} d="M8.4 16V28H6A2.4 2.4 0 0 1 3.6 25.6V18.4A2.4 2.4 0 0 1 6 16ZM23.6 16V28H26A2.4 2.4 0 0 0 28.4 25.6V18.4A2.4 2.4 0 0 0 26 16Z" />
      <path className={styles.letter} d="M16.06 28.19Q14.64 28.19 13.78 27.8Q12.92 27.42 12.52 26.59Q12.13 25.75 12.08 24.38Q12.05 23.46 12.03 22.34Q12.02 21.22 12.02 20.05Q12.02 18.87 12.03 17.76Q12.05 16.65 12.08 15.76Q12.13 14.32 12.54 13.46Q12.96 12.59 13.81 12.2Q14.66 11.81 16.06 11.81Q18.04 11.81 18.95 12.69Q19.87 13.57 19.98 15.61Q20.01 16.11 20.01 16.77Q20.01 17.42 19.98 17.93L17.23 17.93Q17.26 17.33 17.26 16.51Q17.26 15.69 17.23 15.1Q17.2 14.59 16.9 14.32Q16.6 14.05 16.06 14.05Q15.46 14.05 15.15 14.32Q14.85 14.59 14.83 15.1Q14.77 16.21 14.74 17.45Q14.72 18.7 14.72 19.99Q14.72 21.28 14.74 22.52Q14.77 23.77 14.83 24.88Q14.85 25.4 15.15 25.68Q15.46 25.95 16.06 25.95Q16.64 25.95 16.99 25.68Q17.34 25.4 17.37 24.88Q17.39 24.61 17.39 24.2Q17.4 23.8 17.39 23.4Q17.39 23 17.37 22.73L16.23 22.73L16.23 20.35L20.05 20.35Q20.09 21.23 20.08 22.31Q20.07 23.39 20.03 24.38Q19.93 26.42 19.01 27.3Q18.09 28.19 16.06 28.19Z" />
    </svg>
  )
}
