/**
 * 茶壶壶身线稿（不含壶盖和热气）。
 * 开盖动画里的壶（WuxingPourReveal）和登录页展开后落在日期行下面的壶身共用这一份，
 * 两处画法永远一致。
 */

export function TeapotBodyPaths() {
  return (
    <>
      <path
        d="M16,32 C14,52 18,72 32,80 C46,86 60,84 70,72 C78,62 78,46 74,32 Z"
        fill="#D6604A"
        strokeWidth="1.6"
      />
      <path
        d="M14,40 C6,38 2,46 6,52 C10,52 14,50 16,46 Z"
        fill="#D6604A"
        strokeWidth="1.4"
      />
      <path d="M74,38 C84,40 86,58 76,62" strokeWidth="1.5" fill="none" />
      <path d="M28,58 C40,62 56,62 66,58" strokeWidth="0.9" opacity=".5" />
      <circle cx="34" cy="46" r="1.2" fill="#FAE5DD" strokeWidth=".5" opacity=".8" />
      <circle cx="50" cy="42" r="1" fill="#FAE5DD" strokeWidth=".5" opacity=".7" />
      <path
        d="M44,90 c-2,-4 2,-6 0,-10 c4,4 6,2 4,8 c-1,4 -3,5 -4,2 z"
        fill="#E89373"
        strokeWidth=".9"
        opacity=".7"
      />
    </>
  );
}

/** 登录页展开后，落在日期行下面的壶身：裁掉壶盖，只留壶身。 */
export function TeapotRestingBody({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 30 90 66"
      fill="none"
      stroke="#6B2A22"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <TeapotBodyPaths />
    </svg>
  );
}
