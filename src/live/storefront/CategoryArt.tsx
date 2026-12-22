// Keep category artwork independent of merchant-supplied names and images.
export function CategoryArt({ name }: { name: string }) {
  const key = name.toLowerCase();
  const art = !key ? (
    <g>
      <rect x="5" y="5" width="14" height="14" rx="4" fill="#ffbe58" />
      <circle cx="28" cy="12" r="7" fill="#fc7790" />
      <rect x="21" y="21" width="14" height="14" rx="4" fill="#8acbbc" />
      <path d="M12 20 20 29 12 37 4 29Z" fill="#a6baf7" />
    </g>
  ) : /sarung|kain|syal|hijab|tenun/.test(key) ? (
    <g transform="rotate(-10 20 20)">
      <rect x="6" y="6" width="28" height="28" rx="4" fill="#ffbf59" />
      <path d="M12 6h15v28H12z" fill="#c74c4a" />
      <path d="m19.5 8 6 6-6 6-6-6zm0 12 6 6-6 6-6-6z" fill="#ffe9a9" />
      <path d="M7 29h5m15 0h6" />
    </g>
  ) : /celana|jeans/.test(key) ? (
    <g>
      <path d="M10 5h20l4 30H22l-2-18-2 18H6Z" fill="#8cace1" />
      <path d="M10 10h20m-10 0v6m-5-6q0 5-6 6m16-6q0 5 6 6M7 31h11m4 0h11" />
    </g>
  ) : /kebaya|gaun|dress/.test(key) ? (
    <g>
      <path
        d="M15 4 8 8 4 26l5 1 5-13 1 4-5 16q10 4 20 0l-5-16 1-4 5 13 5-1-4-18-7-4Z"
        fill="#ff97ab"
      />
      <path
        d="m15 4 5 10 5-10Zm0 14h10m-5-4v21M12 29l4 3 4-3 4 3 4-3"
        fill="#fff3d7"
      />
    </g>
  ) : /kemeja|kaos|baju|atasan|jaket|pakaian/.test(key) ? (
    <g>
      <path
        d="m14 5-7 3-5 10 7 4 2-5v18h18V17l2 5 7-4-5-10-7-3Z"
        fill="#7ed3bf"
      />
      <path
        d="m14 5 6 6-5 3Zm12 0-6 6 5 3Zm-6 6v24m3-17h4v5h-4Z"
        fill="#fff6cb"
      />
    </g>
  ) : /makan|roti|snack|kue|kuliner/.test(key) ? (
    <g>
      <path d="M5 19h30q-1 15-15 15T5 19" fill="#ff8965" />
      <path d="M7 19q0-8 7-8 6-7 12 0 7 0 7 8Z" fill="#fff1bf" />
      <path d="m23 15 10-12m-6 13 10-9M13 35h14" />
    </g>
  ) : (
    <g>
      <path d="m4 12 16-8 16 8v17l-16 8-16-8Z" fill="#ffca7c" />
      <path d="m4 12 16 8 16-8v17l-16 8V20" fill="#ec9963" />
      <path d="m10 9 16 8v7l4-2v-7L14 7Z" fill="#fff3cc" />
    </g>
  );
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      width="38"
      height="38"
      fill="none"
      stroke="#492e38"
      strokeWidth="1.45"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {art}
    </svg>
  );
}
