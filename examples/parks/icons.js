// One stroke weight for toolbar and list symbols. All icons inherit text color.
const paths = {
  settings: '<path d="M3 5h4m4 0h10M3 12h10m4 0h4M3 19h6m4 0h8"/><circle cx="9" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="11" cy="19" r="2"/>',
  sort: '<path d="M7 20V4L2.8 8.2M7 4l4.2 4.2M17 4v16l-4.2-4.2M17 20l4.2-4.2"/>',
  bookmark: '<path d="M6 4.6Q6 3 7.7 3h8.6Q18 3 18 4.6v16.1L12 16l-6 4.7Z"/>',
  binoculars: '<circle cx="6.25" cy="15.75" r="4.25"/><circle cx="17.75" cy="15.75" r="4.25"/><path d="m2.3 14.2 3.1-8.5Q6 4 8.2 4t2.2 1.7l.1 10m3 0 .1-10Q13.6 4 15.8 4T18.6 5.7l3.1 8.5M10.5 8h3m-3 5h3"/>',
  pin: '<path d="M19 10c0 5.4-7 11.8-7 11.8S5 15.4 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  search: '<circle cx="10.6" cy="10.6" r="7.5"/><path d="m16.1 16.1 5 5"/>',
  back: '<path d="M15.5 4 7.5 12l8 8"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  check: '<path d="m4.5 12.5 5 5L20 6.5"/>',
  mountains: '<path d="m2 19 8-14 8 14H2Zm11-9 3-4 6 13h-4M6.5 11.4l2.3.7 2.4-2 2.6 1.6"/>',
  link: '<path d="M11 5H6Q3.5 5 3.5 7.5v10Q3.5 20 6 20h10q2.5 0 2.5-2.5V13M14 3.5h6.5V10M10.5 13.5l10-10"/>',
};

export function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
}
