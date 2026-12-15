import L from 'leaflet';

const MIN_DIST = 1e-3;
const GOLDEN_ANGLE = 2.399963229728653; // pi * (3 - sqrt(5))
const MAX_FORCE_MARKERS = 120;
const FORCE_ITERATIONS = 40;
const LABEL_PADDING = 4;

let map = null;
let markerList = [];
let polylineList = [];
let lineLength = 3;
let polylineStyle = null;
let hideOverlapping = false;
let listenersBound = false;

function handleZoomStart() {
  if (map) {
    removeAllPolyline(map);
  }
}

function handleZoomEnd() {
  redrawLines(true);
}

function handleMoveEnd() {
  redrawLines(false);
}

export function initialize(leafletMap, onPolylineCreate, options = {}) {
  if (map && listenersBound && map !== leafletMap) {
    unbindListeners(map);
  }
  map = leafletMap;
  polylineList = [];
  polylineStyle = onPolylineCreate ?? ((ply) => {
    ply.setStyle({ color: '#90A4AE' });
  });
  hideOverlapping = Boolean(options.hideOverlapping);

  if (!listenersBound) {
    map.on('zoomstart', handleZoomStart);
    map.on('zoomend', handleZoomEnd);
    map.on('dragend', handleMoveEnd);
    map.on('resize', handleMoveEnd);
    listenersBound = true;
  }

  redrawLines(true);
}

function unbindListeners(leafletMap) {
  leafletMap.off('zoomstart', handleZoomStart);
  leafletMap.off('zoomend', handleZoomEnd);
  leafletMap.off('dragend', handleMoveEnd);
  leafletMap.off('resize', handleMoveEnd);
  listenersBound = false;
}

export function destroy() {
  if (map) {
    removeAllPolyline(map);
    if (listenersBound) {
      unbindListeners(map);
    }
    map = null;
  }
  markerList = [];
  polylineList = [];
}

export function setLineLength(length) {
  lineLength = length;
}

export function getMarkers() {
  return markerList;
}

export function setMarkers(markers) {
  markerList = markers;
}

export function addMarker(marker) {
  markerList.push(marker);
}

export function deleteMarker(marker) {
  const index = markerList.indexOf(marker);
  if (index !== -1) {
    markerList.splice(index, 1);
  }
}

export function getLine(marker) {
  return marker.__ply;
}

export function removeAllPolyline(targetMap = map) {
  if (!targetMap) {
    polylineList = [];
    return;
  }
  for (const ply of polylineList) {
    targetMap.removeLayer(ply);
  }
  polylineList = [];
}

export function resetMarker(marker) {
  const tooltip = marker.getTooltip();
  if (!tooltip) {
    return;
  }
  const content = tooltip.getContent();
  const { options } = tooltip;
  marker.unbindTooltip();
  marker.bindTooltip(content, {
    pane: options.pane,
    offset: options.offset,
    className: options.className,
    permanent: true,
    interactive: true,
    direction: 'center',
    sticky: 'none',
    opacity: options.opacity,
  });
  marker.on('mouseover', () => {
    const el = marker.getTooltip()?._container;
    if (el && marker.__hiddenTooltip) {
      const anchor = map?.latLngToLayerPoint(marker.getLatLng());
      if (anchor) {
        const w = el.offsetWidth || 40;
        const h = el.offsetHeight || 16;
        L.DomUtil.setPosition(el, L.point(Math.round(anchor.x - (w * 0.5)), Math.round(anchor.y - h - 10)));
      }
      el.style.visibility = '';
      el.style.zIndex = '1000';
    }
  });
  marker.on('mouseout', () => {
    const el = marker.getTooltip()?._container;
    if (el && marker.__hiddenTooltip) {
      el.style.visibility = 'hidden';
      el.style.zIndex = '';
    }
  });
  markerList.push(marker);
}

function getScaleFactor() {
  return Math.pow(2, 7 - lineLength);
}

function getIdealRadius() {
  return Math.max(18, 12 * lineLength);
}

function clamp(val, min, max) {
  if (val < min) {
    return min;
  }
  if (val > max) {
    return max;
  }
  return val;
}

function boxesOverlap(ax, ay, aw, ah, bx, by, bw, bh, pad) {
  return (
    ax - pad < bx + bw &&
    ax + aw + pad > bx &&
    ay - pad < by + bh &&
    ay + ah + pad > by
  );
}

function getVisibleItems() {
  const bounds = map.getBounds();
  const nw = map.latLngToLayerPoint(bounds.getNorthWest());
  const se = map.latLngToLayerPoint(bounds.getSouthEast());
  const viewMinX = Math.min(nw.x, se.x);
  const viewMaxX = Math.max(nw.x, se.x);
  const viewMinY = Math.min(nw.y, se.y);
  const viewMaxY = Math.max(nw.y, se.y);
  const margin = 80;

  const items = [];
  for (let i = 0; i < markerList.length; i++) {
    const marker = markerList[i];
    const tooltip = marker.getTooltip();
    const el = tooltip?._container;
    if (!el || !marker._icon) {
      continue;
    }

    const anchor = map.latLngToLayerPoint(marker.getLatLng());
    const inView = (
      anchor.x >= viewMinX - margin &&
      anchor.x <= viewMaxX + margin &&
      anchor.y >= viewMinY - margin &&
      anchor.y <= viewMaxY + margin
    );

    if (!inView) {
      el.style.visibility = 'hidden';
      marker.__hiddenTooltip = true;
      continue;
    }

    el.style.visibility = '';
    marker.__hiddenTooltip = false;
    const w = el.offsetWidth || 40;
    const h = el.offsetHeight || 16;

    items.push({
      marker,
      el,
      ax: anchor.x,
      ay: anchor.y,
      w,
      h,
      cx: anchor.x,
      cy: anchor.y,
      x: 0,
      y: 0,
      visible: true,
    });
  }

  return {
    items,
    viewMinX,
    viewMaxX,
    viewMinY,
    viewMaxY,
  };
}

function initRadialPositions(items, radius) {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const angle = i * GOLDEN_ANGLE;
    item.cx = item.ax + (radius * Math.cos(angle));
    item.cy = item.ay + (radius * Math.sin(angle));
  }
}

function runForceLayout(items, viewMinX, viewMaxX, viewMinY, viewMaxY) {
  const n = items.length;
  if (n === 0) {
    return;
  }

  const width = Math.max(1, map._container.offsetWidth);
  const height = Math.max(1, map._container.offsetHeight);
  const scale = getScaleFactor();
  const area = (width * height) / scale;
  const k = Math.max(20, Math.sqrt(area / n));
  const maxStep = Math.max(12, Math.ceil(width / scale));
  const radius = getIdealRadius();

  initRadialPositions(items, radius);

  const dxArr = new Float64Array(n);
  const dyArr = new Float64Array(n);

  for (let iter = 0; iter < FORCE_ITERATIONS; iter++) {
    const temp = maxStep * (1 - (iter / FORCE_ITERATIONS));
    dxArr.fill(0);
    dyArr.fill(0);

    // Pairwise repulsion between labels (NaN-safe, pure numeric)
    for (let i = 0; i < n; i++) {
      const a = items[i];
      for (let j = i + 1; j < n; j++) {
        const b = items[j];
        let diffX = a.cx - b.cx;
        let diffY = a.cy - b.cy;
        let dist = Math.hypot(diffX, diffY);

        if (dist < MIN_DIST) {
          const angle = (i + j + 1) * GOLDEN_ANGLE;
          diffX = Math.cos(angle);
          diffY = Math.sin(angle);
          dist = 1;
        }

        const minSepX = ((a.w + b.w) * 0.5) + LABEL_PADDING;
        const minSepY = ((a.h + b.h) * 0.5) + LABEL_PADDING;
        const overlapX = minSepX - Math.abs(diffX);
        const overlapY = minSepY - Math.abs(diffY);

        let force = (k * k) / dist;
        if (overlapX > 0 && overlapY > 0) {
          force += Math.min(overlapX, overlapY) * 2.5;
        }

        const fx = (diffX / dist) * force;
        const fy = (diffY / dist) * force;
        dxArr[i] += fx;
        dyArr[i] += fy;
        dxArr[j] -= fx;
        dyArr[j] -= fy;
      }
    }

    // Spring attraction toward each label's marker anchor
    for (let i = 0; i < n; i++) {
      const a = items[i];
      const diffX = a.cx - a.ax;
      const diffY = a.cy - a.ay;
      const dist = Math.hypot(diffX, diffY);
      if (dist > MIN_DIST) {
        const force = (dist * dist) / k;
        dxArr[i] -= (diffX / dist) * force;
        dyArr[i] -= (diffY / dist) * force;
      }
    }

    // Apply clamped displacement
    for (let i = 0; i < n; i++) {
      const a = items[i];
      const dispX = dxArr[i];
      const dispY = dyArr[i];
      const dispLen = Math.hypot(dispX, dispY);
      if (dispLen > MIN_DIST) {
        const stepX = (dispX / dispLen) * Math.min(Math.abs(dispX), temp);
        const stepY = (dispY / dispLen) * Math.min(Math.abs(dispY), temp);
        a.cx += stepX;
        a.cy += stepY;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const a = items[i];
    const halfW = a.w * 0.5;
    const halfH = a.h * 0.5;
    const minX = viewMinX + 4;
    const maxX = Math.max(minX, viewMaxX - a.w - 4);
    const minY = viewMinY + 4;
    const maxY = Math.max(minY, viewMaxY - a.h - 4);

    a.x = Math.round(clamp(a.cx - halfW, minX, maxX));
    a.y = Math.round(clamp(a.cy - halfH, minY, maxY));
  }
}

function runGreedyPlacement(items, viewMinX, viewMaxX, viewMinY, viewMaxY) {
  const placed = [];
  const radius = getIdealRadius();
  const minX = viewMinX + 4;
  const minY = viewMinY + 4;

  // 8 candidate offsets around each anchor point
  const directions = [
    [1, -0.4],
    [-1, -0.4],
    [0, -1],
    [0, 1],
    [1, 0.6],
    [-1, 0.6],
    [1.4, 0],
    [-1.4, 0],
  ];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const maxX = Math.max(minX, viewMaxX - item.w - 4);
    const maxY = Math.max(minY, viewMaxY - item.h - 4);
    let found = false;

    for (let d = 0; d < directions.length; d++) {
      const [dirX, dirY] = directions[d];
      const cx = item.ax + (dirX * (radius + (item.w * 0.35)));
      const cy = item.ay + (dirY * (radius + (item.h * 0.45)));
      const candX = Math.round(clamp(cx - (item.w * 0.5), minX, maxX));
      const candY = Math.round(clamp(cy - (item.h * 0.5), minY, maxY));

      let collides = false;
      for (let j = 0; j < placed.length; j++) {
        const other = placed[j];
        if (boxesOverlap(candX, candY, item.w, item.h, other.x, other.y, other.w, other.h, LABEL_PADDING)) {
          collides = true;
          break;
        }
      }

      if (!collides) {
        item.x = candX;
        item.y = candY;
        item.visible = true;
        placed.push(item);
        found = true;
        break;
      }
    }

    if (!found) {
      item.visible = false;
    }
  }
}

function filterOverlapping(items) {
  const placed = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let collides = false;
    for (let j = 0; j < placed.length; j++) {
      const other = placed[j];
      if (boxesOverlap(item.x, item.y, item.w, item.h, other.x, other.y, other.w, other.h, 2)) {
        collides = true;
        break;
      }
    }
    if (collides) {
      item.visible = false;
    } else {
      item.visible = true;
      placed.push(item);
    }
  }
}

function getLeaderTarget(item) {
  const left = item.x;
  const right = item.x + item.w;
  const top = item.y;
  const bottom = item.y + item.h;

  const targetX = clamp(item.ax, left, right);
  const targetY = clamp(item.ay, top, bottom);
  return L.point(targetX, targetY);
}

export function redrawLines(skipRemove) {
  if (!map || !map._container) {
    return;
  }
  if (!skipRemove) {
    removeAllPolyline(map);
  }
  if (markerList.length === 0) {
    return;
  }

  const {
    items,
    viewMinX,
    viewMaxX,
    viewMinY,
    viewMaxY,
  } = getVisibleItems();

  if (items.length === 0) {
    return;
  }

  if (hideOverlapping && items.length > MAX_FORCE_MARKERS) {
    runGreedyPlacement(items, viewMinX, viewMaxX, viewMinY, viewMaxY);
  } else {
    runForceLayout(items, viewMinX, viewMaxX, viewMinY, viewMaxY);
    if (hideOverlapping) {
      filterOverlapping(items);
    }
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item.visible) {
      item.el.style.visibility = 'hidden';
      item.marker.__hiddenTooltip = true;
      item.marker.__ply = null;
      continue;
    }

    item.el.style.visibility = '';
    item.marker.__hiddenTooltip = false;
    L.DomUtil.setPosition(item.el, L.point(item.x, item.y));

    const edgePoint = getLeaderTarget(item);
    const dist = Math.hypot(edgePoint.x - item.ax, edgePoint.y - item.ay);
    if (dist > 4) {
      const targetLatLng = map.layerPointToLatLng(edgePoint);
      if (Number.isFinite(targetLatLng.lat) && Number.isFinite(targetLatLng.lng)) {
        const ply = L.polyline([item.marker.getLatLng(), targetLatLng]);
        if (polylineStyle) {
          polylineStyle(ply);
        }
        item.marker.__ply = ply;
        polylineList.push(ply);
        ply.addTo(map);
      }
    }
  }
}

export default {
  initialize,
  destroy,
  redrawLines,
  resetMarker,
  getMarkers,
  setMarkers,
  addMarker,
  deleteMarker,
  getLine,
  removeAllPolyline,
  setLineLength,
};
