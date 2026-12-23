// Original line artwork. All actions have accessible names on their buttons.
const paths = {
  vista: '<path d="M2 19 10.7 5.2Q12 3 13.3 5.2L22 19M6.2 19 12 10l5.8 9M10.3 19 12 16.4l1.7 2.6" />',
  compass: '<circle cx="12" cy="12" r="9.4"/><path d="m7.6 16.4 2.3-6.5 6.5-2.3-2.3 6.5z"/><path fill="currentColor" d="m10 10 6-2-2 6z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.7"/><rect x="14" y="3" width="7" height="7" rx="1.7"/><rect x="3" y="14" width="7" height="7" rx="1.7"/><rect x="14" y="14" width="7" height="7" rx="1.7"/>',
  heart: '<path d="M12 20.5C10.1 19.2 2.3 14 2.3 8.6a5.25 5.25 0 0 1 9.7-2.8 5.25 5.25 0 0 1 9.7 2.8c0 5.4-7.8 10.6-9.7 11.9Z"/>',
  pin: '<path d="M19.4 10c0 4.8-5.3 10-7.4 11.9C9.9 20 4.6 14.8 4.6 10A7.4 7.4 0 0 1 19.4 10Z"/><circle cx="12" cy="10" r="2.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  compress: '<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>',
  info: '<circle cx="12" cy="12" r="9.25"/><path d="M11 11.2h1.2v5.3m-1.4 0h2.8"/><circle cx="12" cy="7.6" r="1.18" fill="currentColor" stroke="none"/>',
  left: '<path d="M14.7 4.5 7.2 12l7.5 7.5"/>',
  right: '<path d="m9.3 4.5 7.5 7.5-7.5 7.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

export function symbol(node, name) {
  node.querySelector("svg")?.remove();
  node.insertAdjacentHTML("afterbegin", '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>');
}
