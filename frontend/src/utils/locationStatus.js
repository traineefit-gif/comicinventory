// Shelf status -> label key, badge colour, icon, card outline and image treatment
export const LOCATION_STATUS = {
  active: { key: 'loc.active', cls: 'bg-success', ic: 'check', card: 'ring-2 ring-success/60', img: '' },
  inactive: { key: 'loc.inactive', cls: 'bg-warning', ic: 'pause', card: 'ring-2 ring-warning/70', img: 'grayscale opacity-70' },
  empty: { key: 'loc.empty', cls: 'bg-violet-500', ic: 'box', card: 'ring-2 ring-violet-500/60', img: 'opacity-80' },
}
