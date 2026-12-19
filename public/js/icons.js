/* ------------------------------------------------------------------ */
/*  Icon sprite: hand-drawn SVG icons (no external assets)             */
/* ------------------------------------------------------------------ */

const GLYPH_ATTRS = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

const DOC_PAGE = `
  <path d="M14 7A4 4 0 0 1 18 3h18.8L50.5 16.7V54a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V7z" fill="url(#g-paper)" stroke="#aeb8c7" stroke-width="1"/>
  <path d="M36.8 3 50.5 16.7H40.8a4 4 0 0 1-4-4V3z" fill="#d3dae5" stroke="#aeb8c7" stroke-width="1" stroke-linejoin="round"/>
`;

const FOLDER_BASE = `
  <path d="M4.5 16.5c0-3.3 2.6-6 5.9-6h12.8c1.6 0 3.2.66 4.3 1.85l2.9 3.1c.57.6 1.36.95 2.2.95H53.6c3.3 0 5.9 2.7 5.9 6v3.1H4.5v-9z" fill="url(#g-folder-back)"/>
  <rect x="4" y="19.8" width="56" height="37.7" rx="5.8" fill="url(#g-folder-front)"/>
  <rect x="7" y="21.6" width="50" height="2.4" rx="1.2" fill="#fff" opacity=".3"/>
  <path d="M4 51.5c0 3.2 2.6 6 5.8 6h44.4c3.2 0 5.8-2.8 5.8-6v-2.2H4v2.2z" fill="#0b4db8" opacity=".16"/>
`;

const FOLDER_OVERLAY = 'fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"';

const SPRITE = `
<svg id="icon-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <!-- folders -->
    <linearGradient id="g-folder-back" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#57b2ff"/><stop offset="1" stop-color="#2379e8"/>
    </linearGradient>
    <linearGradient id="g-folder-front" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7acbff"/><stop offset=".42" stop-color="#43a0ff"/><stop offset="1" stop-color="#1c70e6"/>
    </linearGradient>
    <!-- paper -->
    <linearGradient id="g-paper" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e9eef5"/>
    </linearGradient>
    <linearGradient id="g-photo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#58d0ff"/><stop offset="1" stop-color="#2f7bf0"/>
    </linearGradient>
    <linearGradient id="g-red" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ff766d"/><stop offset="1" stop-color="#e5322b"/>
    </linearGradient>
    <linearGradient id="g-orange" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffc04d"/><stop offset="1" stop-color="#f58a1b"/>
    </linearGradient>
    <linearGradient id="g-green" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5fdc74"/><stop offset="1" stop-color="#1cb24a"/>
    </linearGradient>
    <linearGradient id="g-blue" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#58b4ff"/><stop offset="1" stop-color="#1668e8"/>
    </linearGradient>
    <linearGradient id="g-purple" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#c184ff"/><stop offset="1" stop-color="#7f49ea"/>
    </linearGradient>
    <linearGradient id="g-pink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ff83b8"/><stop offset="1" stop-color="#ef3a7c"/>
    </linearGradient>
    <linearGradient id="g-video" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8f7bff"/><stop offset="1" stop-color="#4858ee"/>
    </linearGradient>
    <linearGradient id="g-dark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4a5568"/><stop offset="1" stop-color="#1c2333"/>
    </linearGradient>
    <!-- app icon gradients -->
    <linearGradient id="g-app-blue" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#59bdff"/><stop offset="1" stop-color="#0a66ec"/>
    </linearGradient>
    <linearGradient id="g-app-green" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#5be973"/><stop offset="1" stop-color="#12b53c"/>
    </linearGradient>
    <linearGradient id="g-app-gray" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fbfbfd"/><stop offset="1" stop-color="#cfd4de"/>
    </linearGradient>
    <linearGradient id="g-app-white" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e6e9f0"/>
    </linearGradient>
    <linearGradient id="g-app-red" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ff766d"/><stop offset="1" stop-color="#e63329"/>
    </linearGradient>
    <linearGradient id="g-app-pink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ff83b8"/><stop offset="1" stop-color="#f43f7f"/>
    </linearGradient>
    <linearGradient id="g-app-orange" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffc857"/><stop offset="1" stop-color="#f58a1f"/>
    </linearGradient>
    <linearGradient id="g-app-teal" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#58d6ff"/><stop offset="1" stop-color="#1e93f0"/>
    </linearGradient>
    <linearGradient id="g-app-beige" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f7ead6"/><stop offset="1" stop-color="#d8bf9b"/>
    </linearGradient>
    <linearGradient id="g-app-metal" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#eef0f4"/><stop offset="1" stop-color="#b9bfca"/>
    </linearGradient>
    <linearGradient id="g-yellow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe36e"/><stop offset="1" stop-color="#ffc21f"/>
    </linearGradient>
    <linearGradient id="g-trash-body" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".82"/><stop offset=".5" stop-color="#f1f4f9" stop-opacity=".72"/><stop offset="1" stop-color="#d9dfe8" stop-opacity=".78"/>
    </linearGradient>
    <clipPath id="clip-squircle"><rect x="4" y="4" width="56" height="56" rx="13.6"/></clipPath>
    <clipPath id="clip-face-bubble"><path d="M18 21h28a10 10 0 0 1 10 10v6a10 10 0 0 1-10 10H32.5l-9.5 7.5V47h-5a10 10 0 0 1-10-10v-6a10 10 0 0 1 10-10z"/></clipPath>
  </defs>

  <!-- ============================ GLYPHS (20x20) ============================ -->
  <symbol id="g-home" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M2.8 9.6 10 3.3l7.2 6.3"/><path d="M4.6 8.5v7.3c0 .7.6 1.2 1.2 1.2h2.9v-4.3c0-.5.4-.9.9-.9h.8c.5 0 .9.4.9.9V17h2.9c.7 0 1.2-.5 1.2-1.2V8.5"/></symbol>
  <symbol id="g-desktop" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.5" y="3.3" width="15" height="10.4" rx="1.9"/><path d="M10 13.7v3.1M6.7 16.8h6.6"/></symbol>
  <symbol id="g-documents" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M5.8 2.6h5.1l4.2 4.2v9.1a1.5 1.5 0 0 1-1.5 1.5H5.8a1.5 1.5 0 0 1-1.5-1.5V4.1a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M10.8 2.7v4.2h4.2M7.2 10.4h5.1M7.2 13.2h3.5"/></symbol>
  <symbol id="g-downloads" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="10" cy="10" r="7.4"/><path d="M10 6v7.6M7.1 10.8l2.9 2.9 2.9-2.9"/></symbol>
  <symbol id="g-apps" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M4 16.6 10 3.4l6 13.2M6.7 11.7h6.6"/></symbol>
  <symbol id="g-photos" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.7" y="3.5" width="14.6" height="13" rx="2.4"/><circle cx="7.1" cy="7.9" r="1.25" fill="currentColor" stroke="none"/><path d="M3.4 14.1 7.3 10.2l3.2 3.1 2.5-2.3 3.6 3.2"/></symbol>
  <symbol id="g-music" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M7.7 14.3V4.7l7.2-1.5v9.6"/><ellipse cx="5.5" cy="14.5" rx="2.2" ry="1.9" fill="currentColor" stroke="none"/><ellipse cx="12.7" cy="12.9" rx="2.2" ry="1.9" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-videos" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.7" y="4.4" width="14.6" height="11.2" rx="2.2"/><path d="M8.3 7.5 12.9 10l-4.6 2.5z" fill="currentColor" stroke="currentColor" stroke-width="1.2"/></symbol>
  <symbol id="g-drive" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.4" y="5.2" width="15.2" height="9.6" rx="2.6"/><path d="M5.3 10h5.4"/><circle cx="13.9" cy="10" r=".95" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-network" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="10" cy="10" r="7.4"/><path d="M2.7 10h14.6M10 2.6c4.3 4.2 4.3 10.6 0 14.8M10 2.6c-4.3 4.2-4.3 10.6 0 14.8"/></symbol>
  <symbol id="g-trash" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M3.6 5.6h12.8M8 5.4V4.2c0-.6.5-1 1.1-1h1.8c.6 0 1.1.4 1.1 1v1.2M5.2 5.7l.8 10.2c.1.7.7 1.2 1.4 1.2h5.2c.7 0 1.3-.5 1.4-1.2l.8-10.2M8.3 8.7v5M11.7 8.7v5"/></symbol>
  <symbol id="g-sidebar" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.4" y="3.4" width="15.2" height="13.2" rx="2.8"/><path d="M7.6 3.6v12.8"/><path d="M7.4 3.6H5.2a2.6 2.6 0 0 0-2.6 2.6v7.6a2.6 2.6 0 0 0 2.6 2.6h2.2z" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-chevron-left" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M12.2 4.3 6.4 10l5.8 5.7" stroke-width="1.9"/></symbol>
  <symbol id="g-chevron-right" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M7.8 4.3 13.6 10l-5.8 5.7" stroke-width="1.9"/></symbol>
  <symbol id="g-chevron-down" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M4.5 7.5 10 13l5.5-5.5" stroke-width="1.8"/></symbol>
  <symbol id="g-chevron-up" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M4.5 12.5 10 7l5.5 5.5" stroke-width="1.8"/></symbol>
  <symbol id="g-chevron-updown" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M6.2 7.8 10 4l3.8 3.8M6.2 12.2 10 16l3.8-3.8" stroke-width="1.8"/></symbol>
  <symbol id="g-search" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="8.8" cy="8.8" r="5.2"/><path d="M12.7 12.7 17 17" stroke-width="1.8"/></symbol>
  <symbol id="g-view-grid" viewBox="0 0 20 20"><rect x="3" y="3" width="6.2" height="6.2" rx="1.5" fill="currentColor"/><rect x="10.8" y="3" width="6.2" height="6.2" rx="1.5" fill="currentColor"/><rect x="3" y="10.8" width="6.2" height="6.2" rx="1.5" fill="currentColor"/><rect x="10.8" y="10.8" width="6.2" height="6.2" rx="1.5" fill="currentColor"/></symbol>
  <symbol id="g-view-list" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M7.2 5.2h9.4M7.2 10h9.4M7.2 14.8h9.4" stroke-width="1.8"/><rect x="3" y="4" width="2.4" height="2.4" rx=".7" fill="currentColor" stroke="none"/><rect x="3" y="8.8" width="2.4" height="2.4" rx=".7" fill="currentColor" stroke="none"/><rect x="3" y="13.6" width="2.4" height="2.4" rx=".7" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-view-columns" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.4" y="3.4" width="15.2" height="13.2" rx="2.6"/><path d="M7.5 3.6v12.8M12.3 3.6v12.8"/><path d="M4.4 6.6h1.3M9.3 6.6h1.3M13.8 6.6h1.4M9.3 9.5h1.3M13.8 9.5h1.4" stroke-width="1.4"/></symbol>
  <symbol id="g-view-gallery" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="2.4" y="3.2" width="15.2" height="9.9" rx="2.2"/><path d="M3.3 10.5 6.3 7.8l2.5 2.3 2.2-1.9 2.7 2.4M3.4 16.6h2.6M8.7 16.6h2.6M14 16.6h2.6" stroke-width="1.6"/></symbol>
  <symbol id="g-sort" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M5.6 4.2v11.6M3.2 6.6l2.4-2.4 2.4 2.4M3.2 13.4l2.4 2.4 2.4-2.4M11.2 6.2h5.6M11.2 10h4.2M11.2 13.8h3" stroke-width="1.6"/></symbol>
  <symbol id="g-share" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M6.7 7H4.6A1.6 1.6 0 0 0 3 8.6v6.8A1.6 1.6 0 0 0 4.6 17h10.8a1.6 1.6 0 0 0 1.6-1.6V8.6A1.6 1.6 0 0 0 15.4 7h-2.1M10 12.2V2.9M7.1 5.7 10 2.8l2.9 2.9"/></symbol>
  <symbol id="g-tag" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M2.9 9.3V4.3c0-.8.6-1.4 1.4-1.4h5l7.9 7.9c.55.55.55 1.45 0 2l-4.9 4.9c-.55.55-1.45.55-2 0z"/><circle cx="6.5" cy="6.4" r="1.15" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-more" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="10" cy="10" r="7.4"/><circle cx="6.2" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="13.8" cy="10" r="1" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-ellipsis" viewBox="0 0 20 20"><circle cx="4.2" cy="10" r="1.45" fill="currentColor"/><circle cx="10" cy="10" r="1.45" fill="currentColor"/><circle cx="15.8" cy="10" r="1.45" fill="currentColor"/></symbol>
  <symbol id="g-plus" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M10 3.8v12.4M3.8 10h12.4" stroke-width="1.8"/></symbol>
  <symbol id="g-minus" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M3.8 10h12.4" stroke-width="1.8"/></symbol>
  <symbol id="g-x" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M5 5l10 10M15 5 5 15" stroke-width="1.8"/></symbol>
  <symbol id="g-check" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M3.8 10.5 8 14.7l8.2-9.2" stroke-width="1.9"/></symbol>
  <symbol id="g-info" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="10" cy="10" r="7.4"/><path d="M10 9.2v4.6"/><circle cx="10" cy="6.4" r=".95" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-pencil" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M3.2 16.8 4 13l9.8-9.8a1.45 1.45 0 0 1 2 0l1 1a1.45 1.45 0 0 1 0 2L7 16zM12.4 4.7l2.9 2.9"/></symbol>
  <symbol id="g-copy" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="6.8" y="6.8" width="9.6" height="10" rx="2"/><path d="M13.2 6.6V5.2a2 2 0 0 0-2-2H5.4a2 2 0 0 0-2 2v6.6a2 2 0 0 0 2 2h1.4"/></symbol>
  <symbol id="g-cut" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="5.3" cy="14.6" r="2.4"/><circle cx="14.7" cy="14.6" r="2.4"/><path d="M7 12.8 14.2 3M13 12.8 5.8 3"/></symbol>
  <symbol id="g-paste" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="4.2" y="4.3" width="11.6" height="13" rx="2"/><path d="M7.5 4.2V3.5c0-.6.5-1 1-1h3c.6 0 1 .4 1 1v.7"/><path d="M7.4 9.2h5.2M7.4 12.4h3.6"/></symbol>
  <symbol id="g-folder-plus" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M2.7 15.4V5.2c0-.9.7-1.6 1.6-1.6h3.6c.5 0 1 .2 1.3.6l1.3 1.4c.2.2.4.3.7.3h4.4c.9 0 1.6.7 1.6 1.6v2"/><path d="M2.7 8h14.6v2.2M2.7 15.4c0 .9.7 1.6 1.6 1.6h7.1M15.3 12.2v5.2M12.7 14.8H18" /></symbol>
  <symbol id="g-open" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M9.2 4.2H5A2.2 2.2 0 0 0 2.8 6.4v8.8A2.2 2.2 0 0 0 5 17.4h8.8a2.2 2.2 0 0 0 2.2-2.2V11M11.4 3.2h5.6v5.6M16.8 3.4 9.4 10.8"/></symbol>
  <symbol id="g-eye" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M1.9 10S4.8 4.7 10 4.7 18.1 10 18.1 10 15.2 15.3 10 15.3 1.9 10 1.9 10z"/><circle cx="10" cy="10" r="2.6"/></symbol>
  <symbol id="g-restore" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M3.2 10a6.8 6.8 0 1 0 2.1-4.9M3 3.6v3.6h3.6"/></symbol>
  <symbol id="g-refresh" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M16.4 8.2A6.7 6.7 0 0 0 4.7 5.5L3.2 7.2M3.6 11.8a6.7 6.7 0 0 0 11.7 2.7l1.5-1.7"/><path d="M3.1 3.7v3.6h3.6M16.9 16.3v-3.6h-3.6"/></symbol>
  <symbol id="g-wifi" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M2.5 7.4a11.3 11.3 0 0 1 15 0M5.2 10.3a7.4 7.4 0 0 1 9.6 0M7.8 13.2a3.5 3.5 0 0 1 4.4 0" stroke-width="1.8"/><circle cx="10" cy="16" r="1.2" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-battery" viewBox="0 0 30 16"><rect x="1.2" y="2.4" width="23.6" height="11.2" rx="3.4" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".55"/><rect x="3.2" y="4.4" width="17.4" height="7.2" rx="1.8" fill="currentColor"/><path d="M26.6 5.6v4.8c1.2-.3 1.9-1.1 1.9-2.4s-.7-2.1-1.9-2.4z" fill="currentColor" opacity=".6"/></symbol>
  <symbol id="g-control-center" viewBox="0 0 20 20"><rect x="2.6" y="3.4" width="14.8" height="5.6" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="12.6" cy="6.2" r="1.8" fill="currentColor"/><rect x="2.6" y="11" width="14.8" height="5.6" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="7.4" cy="13.8" r="1.8" fill="currentColor"/></symbol>
  <symbol id="g-sun" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="10" cy="10" r="3.3"/><path d="M10 2.2v1.7M10 16.1v1.7M2.2 10h1.7M16.1 10h1.7M4.5 4.5l1.2 1.2M14.3 14.3l1.2 1.2M15.5 4.5l-1.2 1.2M5.7 14.3l-1.2 1.2" stroke-width="1.6"/></symbol>
  <symbol id="g-moon" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M16.2 12.2A7 7 0 0 1 7.8 3.8a7.1 7.1 0 1 0 8.4 8.4z"/></symbol>
  <symbol id="g-bluetooth" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M6 6.2 14 13.8 10 17V3l4 3.2L6 13.8"/></symbol>
  <symbol id="g-lock" viewBox="0 0 20 20" ${GLYPH_ATTRS}><rect x="4" y="8.8" width="12" height="8.4" rx="2.2"/><path d="M6.6 8.6V6.3a3.4 3.4 0 0 1 6.8 0v2.3"/></symbol>
  <symbol id="g-power" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M10 2.6v7M6.1 4.9a6.3 6.3 0 1 0 7.8 0"/></symbol>
  <symbol id="g-alert" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M10 2.9 18 16.4H2z" stroke-linejoin="round"/><path d="M10 7.8v4.2"/><circle cx="10" cy="14.2" r=".9" fill="currentColor" stroke="none"/></symbol>
  <symbol id="g-play" viewBox="0 0 20 20"><path d="M6 3.8 16 10 6 16.2z" fill="currentColor"/></symbol>
  <symbol id="g-star" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="m10 2.7 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8l5-.7z"/></symbol>
  <symbol id="g-airplay" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M3 13.4V5.6c0-.9.7-1.6 1.6-1.6h10.8c.9 0 1.6.7 1.6 1.6v7.8M6.9 16.6 10 12.6l3.1 4z"/></symbol>
  <symbol id="g-bell" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M5 14.3V9.2a5 5 0 0 1 10 0v5.1M3.6 14.4h12.8M8.4 16.8a1.7 1.7 0 0 0 3.2 0"/></symbol>
  <symbol id="g-color-tag" viewBox="0 0 20 20" ${GLYPH_ATTRS}><circle cx="10" cy="10" r="6.8"/></symbol>
  <symbol id="g-folder" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M2.7 15.3V5.2c0-.9.7-1.6 1.6-1.6h3.5c.5 0 1 .2 1.3.6l1.3 1.4c.2.2.5.3.7.3h4.5c.9 0 1.7.7 1.7 1.6v7.8c0 .9-.8 1.6-1.7 1.6H4.3c-.9 0-1.6-.7-1.6-1.6z"/></symbol>
  <symbol id="g-eject" viewBox="0 0 20 20" ${GLYPH_ATTRS}><path d="M10 4.2 16 12H4zM4.8 15.2h10.4" stroke-width="1.7"/></symbol>
  <symbol id="g-grid" viewBox="0 0 20 20"><rect x="3" y="3" width="6.2" height="6.2" rx="1.5" fill="currentColor"/><rect x="10.8" y="3" width="6.2" height="6.2" rx="1.5" fill="currentColor"/><rect x="3" y="10.8" width="6.2" height="6.2" rx="1.5" fill="currentColor"/><rect x="10.8" y="10.8" width="6.2" height="6.2" rx="1.5" fill="currentColor"/></symbol>

  <!-- ============================ FILE & FOLDER ICONS (64x64) ============================ -->
  <symbol id="i-folder" viewBox="0 0 64 64">${FOLDER_BASE}</symbol>

  <symbol id="i-folder-desktop" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><rect x="19.5" y="29" width="25" height="16" rx="2.4"/><path d="M25.5 51h13M32 45v6"/></g>
  </symbol>
  <symbol id="i-folder-documents" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><path d="M23.5 28h11l6.5 6.5V51h-17.5zM34.3 28v6.7h6.7M27.5 39.5h7.5M27.5 44.5h7.5"/></g>
  </symbol>
  <symbol id="i-folder-downloads" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><circle cx="32" cy="39.5" r="11.5"/><path d="M32 32v13M26.6 40l5.4 5.4 5.4-5.4"/></g>
  </symbol>
  <symbol id="i-folder-applications" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><path d="M22.5 50.5 32 29l9.5 21.5M26.2 42.5h11.6"/></g>
  </symbol>
  <symbol id="i-folder-home" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><path d="M20.5 40 32 29.5 43.5 40M24.3 37.2v13.3h5.2v-6.3h5v6.3h5.2V37.2"/></g>
  </symbol>
  <symbol id="i-folder-pictures" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><rect x="21" y="30" width="22" height="18" rx="2.6"/><circle cx="27.3" cy="36.2" r="1.9" fill="#fff" stroke="none"/><path d="M21.8 46.2 28 40.3l4.3 4.2 3.2-3 5.7 5"/></g>
  </symbol>
  <symbol id="i-folder-music" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><path d="M28 46V32l11-2.4v13.2"/><ellipse cx="25.3" cy="46.2" rx="3.6" ry="3.2" fill="#fff" stroke="none"/><ellipse cx="36.3" cy="42.8" rx="3.6" ry="3.2" fill="#fff" stroke="none"/></g>
  </symbol>
  <symbol id="i-folder-videos" viewBox="0 0 64 64">${FOLDER_BASE}
    <g ${FOLDER_OVERLAY}><rect x="20.5" y="30" width="23" height="18" rx="3"/><path d="M29.5 34.5 37 39l-7.5 4.5z" fill="#fff" stroke="none"/></g>
  </symbol>

  <!-- documents -->
  <symbol id="i-file-text" viewBox="0 0 64 64">${DOC_PAGE}
    <path d="M22 25h20M22 31h20M22 37h15M22 43h18M22 49h10" fill="none" stroke="#9aa6b8" stroke-width="2.4" stroke-linecap="round"/>
  </symbol>
  <symbol id="i-file-generic" viewBox="0 0 64 64">${DOC_PAGE}
    <path d="M22 27h14M22 34h20M22 41h11" fill="none" stroke="#b3bdcc" stroke-width="2.4" stroke-linecap="round"/>
  </symbol>
  <symbol id="i-file-code" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="15.5" y="24.5" width="33" height="21" rx="4.5" fill="url(#g-dark)"/>
    <text x="32" y="39.4" text-anchor="middle" font-family="Consolas, Menlo, monospace" font-weight="700" font-size="11.2" fill="#7ee787">&lt;/&gt;</text>
  </symbol>
  <symbol id="i-file-image" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="18" y="23" width="28" height="23" rx="3.4" fill="url(#g-photo)"/>
    <circle cx="25" cy="29.8" r="2.6" fill="#fff"/>
    <path d="M19.5 42.5 27 35.2l5 4.7 4.3-4 6.5 6.2v1.4a2.5 2.5 0 0 1-2.5 2.5H21.5a2 2 0 0 1-2-2z" fill="#fff" opacity=".82"/>
  </symbol>
  <symbol id="i-file-pdf" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="15.5" y="25" width="33" height="19.5" rx="4" fill="url(#g-red)"/>
    <text x="32" y="38.7" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="800" font-size="11.2" letter-spacing=".2" fill="#fff">PDF</text>
  </symbol>
  <symbol id="i-file-audio" viewBox="0 0 64 64">${DOC_PAGE}
    <circle cx="32" cy="35" r="13.2" fill="url(#g-pink)"/>
    <path d="M29.2 41.4V31.6l8.2-1.9v9.5" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse cx="27.1" cy="41.7" rx="2.7" ry="2.3" fill="#fff"/><ellipse cx="35.3" cy="39.8" rx="2.7" ry="2.3" fill="#fff"/>
  </symbol>
  <symbol id="i-file-video" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="16.5" y="24.5" width="31" height="21" rx="5" fill="url(#g-video)"/>
    <path d="M28.4 30.8 38 35l-9.6 4.2z" fill="#fff"/>
  </symbol>
  <symbol id="i-file-archive" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="16.5" y="24.5" width="31" height="21" rx="5" fill="url(#g-orange)"/>
    <path d="M32 25.5v6.2" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
    <rect x="29.4" y="31.7" width="5.2" height="5.4" rx="1.5" fill="#fff"/>
    <path d="M32 38v2.2M32 42.4v1.2" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
  </symbol>
  <symbol id="i-file-doc" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="16.5" y="24" width="31" height="22" rx="4.6" fill="url(#g-blue)"/>
    <text x="32" y="40.2" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="800" font-size="15" fill="#fff">W</text>
  </symbol>
  <symbol id="i-file-sheet" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="16.5" y="24" width="31" height="22" rx="4.6" fill="url(#g-green)"/>
    <text x="32" y="40.2" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="800" font-size="15" fill="#fff">X</text>
  </symbol>
  <symbol id="i-file-slide" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="16.5" y="24" width="31" height="22" rx="4.6" fill="url(#g-orange)"/>
    <text x="32" y="40.2" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="800" font-size="15" fill="#fff">P</text>
  </symbol>
  <symbol id="i-file-font" viewBox="0 0 64 64">${DOC_PAGE}
    <rect x="16" y="24.5" width="32" height="21" rx="4.6" fill="url(#g-purple)"/>
    <text x="32" y="39.8" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="13.5" fill="#fff">Aa</text>
  </symbol>
  <symbol id="i-file-app" viewBox="0 0 64 64">
    <rect x="14" y="14" width="36" height="36" rx="9.5" fill="url(#g-app-blue)"/>
    <rect x="14" y="14" width="36" height="36" rx="9.5" fill="none" stroke="#0a3f9e" stroke-opacity=".22"/>
    <path d="M22.2 42.5 32 21.5l9.8 21M26.2 35.2h11.6" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
  </symbol>

  <!-- ============================ APP ICONS (64x64) ============================ -->
  <symbol id="app-finder" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-blue)"/>
    <path d="M32 4h14.4A13.6 13.6 0 0 1 60 17.6v28.8A13.6 13.6 0 0 1 46.4 60H32z" fill="#001a4d" opacity=".16"/>
    <path d="M4 20c8-9 20-12 28-12s20 3 28 12v-2.4A13.6 13.6 0 0 0 46.4 4H17.6A13.6 13.6 0 0 0 4 17.6z" fill="#fff" opacity=".14"/>
    <path d="M22.8 22.8v5.8M41.2 22.8v5.8" stroke="#0a2a66" stroke-width="4.2" stroke-linecap="round"/>
    <path d="M18.4 35.4c6.8 11.6 20.4 11.6 27.2 0" fill="none" stroke="#0a2a66" stroke-width="4.2" stroke-linecap="round"/>
    <path d="M21.5 37.6c6 8.6 17 8.6 23 0" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>
  </symbol>

  <symbol id="app-launchpad" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-gray)"/>
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#9aa1ad" stroke-opacity=".35"/>
    <rect x="12.5" y="12.5" width="10.6" height="10.6" rx="2.8" fill="#ff6b62"/><rect x="26.7" y="12.5" width="10.6" height="10.6" rx="2.8" fill="#ffb340"/><rect x="40.9" y="12.5" width="10.6" height="10.6" rx="2.8" fill="#ffd84d"/>
    <rect x="12.5" y="26.7" width="10.6" height="10.6" rx="2.8" fill="#4fd66b"/><rect x="26.7" y="26.7" width="10.6" height="10.6" rx="2.8" fill="#3bb8ff"/><rect x="40.9" y="26.7" width="10.6" height="10.6" rx="2.8" fill="#5b7cfa"/>
    <rect x="12.5" y="40.9" width="10.6" height="10.6" rx="2.8" fill="#b57bff"/><rect x="26.7" y="40.9" width="10.6" height="10.6" rx="2.8" fill="#ff7eb6"/><rect x="40.9" y="40.9" width="10.6" height="10.6" rx="2.8" fill="#a3acb9"/>
  </symbol>

  <symbol id="app-safari" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-teal)"/>
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#0b5fc4" stroke-opacity=".35"/>
    <circle cx="32" cy="32" r="21.5" fill="#f7f9fc"/>
    <circle cx="32" cy="32" r="21.5" fill="none" stroke="#c4cfdd" stroke-width="1.2"/>
    <circle cx="32" cy="32" r="18.4" fill="none" stroke="#d5ddea" stroke-width=".8" stroke-dasharray="1.2 7.3"/>
    <g transform="rotate(42 32 32)">
      <path d="M32 11.5 36.6 32h-9.2z" fill="#ff4b40"/>
      <path d="M32 52.5 27.4 32h9.2z" fill="#c9d2df"/>
      <path d="M32 11.5 36.6 32h-4.6z" fill="#ff7b72"/>
      <circle cx="32" cy="32" r="1.6" fill="#fff"/>
    </g>
  </symbol>

  <symbol id="app-messages" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-green)"/>
    <path d="M18 21h28a10 10 0 0 1 10 10v6a10 10 0 0 1-10 10H32.5l-9.5 7.5V47h-5a10 10 0 0 1-10-10v-6a10 10 0 0 1 10-10z" fill="#fff"/>
  </symbol>

  <symbol id="app-mail" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-blue)"/>
    <rect x="11" y="18.5" width="42" height="27" rx="4.2" fill="#fff"/>
    <path d="M12.6 21.2 32 35.4l19.4-14.2" fill="none" stroke="#2a8af5" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
    <path d="M12.4 43.6 25 32.8M51.6 43.6 39 32.8" fill="none" stroke="#c9dcf5" stroke-width="1.3" stroke-linecap="round"/>
  </symbol>

  <symbol id="app-maps" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="#dcefdc"/>
    <g clip-path="url(#clip-squircle)">
      <rect x="4" y="4" width="56" height="56" fill="#e9f3df"/>
      <path d="M4 36c10-6 18-2 26 2s16 8 30 2v20H4z" fill="#9fd8ff"/>
      <path d="M4 12c8 4 14 2 20-2l-4 22c-7 3-11 5-16 3z" fill="#b8e6a4"/>
      <path d="M38 4c8 5 14 9 22 8v14c-9 1-14-3-21-2-6 1-9-3-9-8s3-9 8-12z" fill="#c3eaae"/>
      <path d="M20 4c8 13 11 28 8 56M4 30c18-2 32 2 56 8" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/>
      <path d="M20 4c8 13 11 28 8 56" fill="none" stroke="#ffd66b" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M43 20a7 7 0 0 0-7 7c0 5.2 7 11.2 7 11.2S50 32.2 50 27a7 7 0 0 0-7-7z" fill="#ff4b40"/>
      <circle cx="43" cy="27" r="2.5" fill="#fff"/>
    </g>
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#000" stroke-opacity=".14"/>
  </symbol>

  <symbol id="app-photos" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-white)"/>
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#a6adba" stroke-opacity=".4"/>
    <g transform="translate(32 32)">
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#ff9f0a" transform="rotate(0)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#ffd60a" transform="rotate(45)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#30d158" transform="rotate(90)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#40c8e0" transform="rotate(135)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#0a84ff" transform="rotate(180)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#5e5ce6" transform="rotate(225)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#bf5af2" transform="rotate(270)"/>
      <ellipse cx="0" cy="-10.5" rx="4.5" ry="9.5" fill="#ff375f" transform="rotate(315)"/>
      <circle cx="0" cy="0" r="3.4" fill="#fff" opacity=".85"/>
    </g>
  </symbol>

  <symbol id="app-facetime" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-green)"/>
    <rect x="11" y="21.5" width="27" height="21" rx="5.2" fill="#fff"/>
    <path d="M39 30.2 51 24v16l-12-6.2z" fill="#fff"/>
  </symbol>

  <symbol id="app-contacts" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-beige)"/>
    <circle cx="32" cy="25.5" r="9.6" fill="#8d7559"/>
    <path d="M14 58c.9-12.2 8.6-18.2 18-18.2s17.1 6 18 18.2z" fill="#8d7559"/>
    <rect x="53.5" y="14" width="4.5" height="4.5" rx="1.2" fill="#ff6b62"/><rect x="53.5" y="22" width="4.5" height="4.5" rx="1.2" fill="#ffb340"/><rect x="53.5" y="30" width="4.5" height="4.5" rx="1.2" fill="#4fd66b"/><rect x="53.5" y="38" width="4.5" height="4.5" rx="1.2" fill="#3bb8ff"/>
  </symbol>

  <symbol id="app-reminders" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-white)"/>
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#a6adba" stroke-opacity=".4"/>
    <circle cx="18.5" cy="19" r="3.3" fill="#0a84ff"/><circle cx="18.5" cy="31.5" r="3.3" fill="#ff453a"/><circle cx="18.5" cy="44" r="3.3" fill="#ff9f0a"/>
    <path d="M27 19h20M27 31.5h16M27 44h12.5" fill="none" stroke="#b8c0cc" stroke-width="3" stroke-linecap="round"/>
  </symbol>

  <symbol id="app-notes" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-white)"/>
    <path d="M4 17.6A13.6 13.6 0 0 1 17.6 4h28.8A13.6 13.6 0 0 1 60 17.6V23H4z" fill="url(#g-yellow)"/>
    <path d="M4 23h56" stroke="#d99a0d" stroke-opacity=".45" stroke-width="1"/>
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#a6adba" stroke-opacity=".4"/>
    <path d="M14 33h36M14 41h36M14 49h24" fill="none" stroke="#c3cad5" stroke-width="2.6" stroke-linecap="round"/>
  </symbol>

  <symbol id="app-music" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-pink)"/>
    <path d="M25 43V25l19-4.4V38" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse cx="20.8" cy="43.6" rx="5.2" ry="4.5" fill="#fff"/><ellipse cx="39.8" cy="38.4" rx="5.2" ry="4.5" fill="#fff"/>
  </symbol>

  <symbol id="app-appstore" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-teal)"/>
    <path d="M20 45 32 21.5 44 45M25.4 36h13.2" fill="none" stroke="#fff" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>
  </symbol>

  <symbol id="app-settings" viewBox="0 0 64 64">
    <rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-metal)"/>
    <g transform="translate(32 32)" fill="#6d7684">
      <rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(0)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(45)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(90)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(135)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(180)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(225)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(270)"/><rect x="-3.3" y="-22.5" width="6.6" height="10" rx="2.2" transform="rotate(315)"/>
      <circle cx="0" cy="0" r="17" fill="#8a93a1"/>
      <circle cx="0" cy="0" r="12.5" fill="#bfc6d0"/>
      <circle cx="0" cy="0" r="6" fill="#5b6472"/>
      <circle cx="0" cy="0" r="2.4" fill="#eef0f4"/>
    </g>
  </symbol>

  <symbol id="app-trash" viewBox="0 0 64 64">
    <path d="M25.5 11.2c0-3.3 2.2-5.4 6.5-5.4s6.5 2.1 6.5 5.4" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="3" stroke-linecap="round"/>
    <rect x="13.5" y="10.8" width="37" height="5.4" rx="2.7" fill="#fff" fill-opacity=".88"/>
    <path d="M17.5 18h29l-2.6 34.2a5.4 5.4 0 0 1-5.4 4.9H25.5a5.4 5.4 0 0 1-5.4-4.9z" fill="url(#g-trash-body)" stroke="#fff" stroke-opacity=".75" stroke-width="1.2"/>
    <path d="M24 24v24M32 24v26M40 24v24" fill="none" stroke="#8e9aa9" stroke-opacity=".5" stroke-width="2.2" stroke-linecap="round"/>
  </symbol>

  <symbol id="app-trash-full" viewBox="0 0 64 64">
    <path d="M25.5 11.2c0-3.3 2.2-5.4 6.5-5.4s6.5 2.1 6.5 5.4" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="3" stroke-linecap="round"/>
    <g>
      <path d="M18 16.5c2-7 6.5-9.5 11-9.2 2.8-3.4 8.2-3 10.8-.5 4 .2 7 3 7.6 7.2l.6 4.5H18z" fill="#fff4df"/>
      <path d="M23.5 12.5c3 2.4 7 2 9.4-.4M35.5 8.5c2.3 2.5 5.3 3 7.8 2.2M28 15.2l3.4-4.6 4 3.1 4-2.7" fill="none" stroke="#c9b48f" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <rect x="13.5" y="10.8" width="37" height="5.4" rx="2.7" fill="#fff" fill-opacity=".92"/>
    <path d="M17.5 18h29l-2.6 34.2a5.4 5.4 0 0 1-5.4 4.9H25.5a5.4 5.4 0 0 1-5.4-4.9z" fill="url(#g-trash-body)" stroke="#fff" stroke-opacity=".8" stroke-width="1.2"/>
    <path d="M24 24v24M32 24v26M40 24v24" fill="none" stroke="#8e9aa9" stroke-opacity=".5" stroke-width="2.2" stroke-linecap="round"/>
  </symbol>

  <symbol id="app-trash-white" viewBox="0 0 64 64">
    <path d="M25.5 11.2c0-3.3 2.2-5.4 6.5-5.4s6.5 2.1 6.5 5.4" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <rect x="13.5" y="10.8" width="37" height="5.4" rx="2.7" fill="currentColor"/>
    <path d="M17.5 18h29l-2.6 34.2a5.4 5.4 0 0 1-5.4 4.9H25.5a5.4 5.4 0 0 1-5.4-4.9z" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M24.5 24.5v23M32 24.5v25M39.5 24.5v23" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".7"/>
  </symbol>
</svg>`;

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

export function injectSprite() {
  const holder = document.createElement('div');
  holder.innerHTML = SPRITE;
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.prepend(holder.firstElementChild);
}

export function glyph(name, size = 18, cls = '') {
  return `<svg class="glyph ${cls}" width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><use href="#g-${name}"/></svg>`;
}

export function appIcon(name, size = 52, cls = '') {
  return `<svg class="app-icon ${cls}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><use href="#app-${name}"/></svg>`;
}

const CODE_EXTS = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'css', 'scss', 'less', 'vue', 'svelte', 'html', 'htm',
  'py', 'rb', 'php', 'java', 'c', 'h', 'cpp', 'cc', 'hpp', 'cs', 'go', 'rs', 'swift', 'kt',
  'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1', 'sql', 'r', 'lua', 'dart', 'json', 'jsonc', 'xml',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'tex', 'srt', 'vtt',
]);

const CATEGORY_ICON = {
  image: 'i-file-image',
  pdf: 'i-file-pdf',
  audio: 'i-file-audio',
  video: 'i-file-video',
  archive: 'i-file-archive',
  doc: 'i-file-doc',
  sheet: 'i-file-sheet',
  slide: 'i-file-slide',
  app: 'i-file-app',
  font: 'i-file-font',
};

export function iconIdForItem(item) {
  if (!item) return 'i-file-generic';
  if (item.isDirectory) {
    if (item.special) return `i-folder-${item.special}`;
    return 'i-folder';
  }
  if (item.category === 'text') {
    return CODE_EXTS.has((item.ext || '').toLowerCase()) ? 'i-file-code' : 'i-file-text';
  }
  return CATEGORY_ICON[item.category] || 'i-file-generic';
}

/* 缩略图 URL 解析器：默认拼 /api/raw（Node 服务）；桌面壳下 app.js 用 setRawUrlResolver 换成 Tauri asset 协议 */
let rawUrlResolver = (item) => `/api/raw?path=${encodeURIComponent(item.path)}&v=${Math.floor(item.mtime || 0)}`;
export function setRawUrlResolver(fn) {
  if (typeof fn === 'function') rawUrlResolver = fn;
}

export function fileIcon(item, { size = 64, cls = '', thumb = false } = {}) {
  if (thumb && item && item.isImage) {
    const fallback = iconIdForItem(item);
    return `<span class="thumb-wrap ${cls}" data-fallback-icon="${fallback}">` +
      `<img class="thumb-img" src="${rawUrlResolver(item)}" alt="" draggable="false" loading="lazy" decoding="async">` +
      `</span>`;
  }
  return `<svg class="file-icon ${cls}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><use href="#${iconIdForItem(item)}"/></svg>`;
}

export function fallbackSvg(iconId) {
  return `<svg class="file-icon" width="100%" height="100%" viewBox="0 0 64 64" aria-hidden="true"><use href="#${iconId}"/></svg>`;
}

export function appleLogo(size = 15) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>`;
}

export function calendarIcon() {
  const now = new Date();
  const month = now.toLocaleString('en-US', { month: 'short' }).toUpperCase();
  const day = now.getDate();
  return `<svg class="app-icon" width="52" height="52" viewBox="0 0 64 64" aria-hidden="true">` +
    `<rect x="4" y="4" width="56" height="56" rx="13.6" fill="url(#g-app-white)"/>` +
    `<rect x="4" y="4" width="56" height="56" rx="13.6" fill="none" stroke="#a6adba" stroke-opacity=".4"/>` +
    `<path d="M4 17.6A13.6 13.6 0 0 1 17.6 4h28.8A13.6 13.6 0 0 1 60 17.6V21H4z" fill="url(#g-app-red)"/>` +
    `<text x="32" y="17.6" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="700" font-size="9.6" letter-spacing="1" fill="#fff">${month}</text>` +
    `<text x="32" y="47" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="500" font-size="27" fill="#1d1d1f">${day}</text>` +
    `</svg>`;
}

export const DOCK_APPS = [
  { id: 'finder', label: 'Finder' },
  { id: 'launchpad', label: 'Launchpad' },
  { id: 'safari', label: 'Safari' },
  { id: 'messages', label: 'Messages' },
  { id: 'mail', label: 'Mail' },
  { id: 'maps', label: 'Maps' },
  { id: 'photos', label: 'Photos' },
  { id: 'facetime', label: 'FaceTime' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'notes', label: 'Notes' },
  { id: 'music', label: 'Music' },
  { id: 'appstore', label: 'App Store' },
  { id: 'settings', label: 'System Settings' },
];
