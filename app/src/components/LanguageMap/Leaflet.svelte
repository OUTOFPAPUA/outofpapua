<script>
  import 'leaflet.fullscreen';
  import 'leaflet.fullscreen/Control.FullScreen.css';
  import 'leaflet/dist/leaflet.css';
  import L from 'leaflet';
  import baseMaps from '$lib/basemaps.json';
  import tooltipLayout from '$lib/tooltip_layout';
  import { escapeHtml as escape } from '$lib/util';
  import { getBounds } from '$lib/leaflet';
  import { maxZoom } from '$lib/preferences';
  import { onDestroy, onMount } from 'svelte';

  export let languages;
  export let families;
  export let languageMarkers;
  export let baseMap;
  export let showLanguageNames;
  export let lineLength;

  let map;
  let layer;

  $: if (map && baseMap) {
    const selectedBaseMap = baseMaps[baseMap] ?? baseMaps['esri-gray-canvas'];
    layer?.remove();
    layer = L.tileLayer(selectedBaseMap.url, {
      attribution: selectedBaseMap.attribution,
    }).addTo(map);
  }

  $: updateMarkers(showLanguageNames);

  onMount(() => {
    map = L.map('map', {
      fullscreenControl: true,
      maxZoom,
      scrollWheelZoom: false,
      zoomDelta: 0.5,
      zoomSnap: 0.5,
    });

    if (languages.length) {
      map.fitBounds(getBounds(languages));
    }

    initializeMap();
  });

  onDestroy(() => {
    if (map) {
      tooltipLayout.destroy();
      map.remove();
    }
  });

  function initializeMap() {
    initializeMarkers();
    tooltipLayout.initialize(map, (ply) => {
      ply.setStyle({
        color: '#999',
        weight: 2,
      });
    }, { hideOverlapping: true });
  }

  function initializeMarkers() {
    for (const { language, marker } of languageMarkers) {
      removeMarker(marker.markerObj);
      marker.markerObj = createMarker(language);
    }
    if (showLanguageNames) {
      tooltipLayout.setLineLength(lineLength);
    }
  }

  function updateMarkers() {
    if (map) {
      initializeMarkers();
      if (showLanguageNames) {
        tooltipLayout.redrawLines();
      } else {
        tooltipLayout.removeAllPolyline(map);
      }
    }
  }

  function createMarker(language) {
    const markerObj = L.marker(language.location, {
      icon: getIcon(language),
    })
    .addTo(map);

    markerObj.bindPopup(getPopupHtml(language));

    if (showLanguageNames) {
      markerObj.bindTooltip(getMarkerHtml(language), { className: 'marker-small' });
      tooltipLayout.resetMarker(markerObj);
    } else {
      markerObj.bindTooltip(getMarkerHtml(language), { className: 'marker' });
    }

    return markerObj;
  }

  function removeMarker(markerObj) {
    if (markerObj) {
      markerObj.remove();
      tooltipLayout.deleteMarker(markerObj);
    }
  }

  export function updateFamily(id) {
    for (const { language, marker } of languageMarkers) {
      if (language.ancestor_id === id) {
        removeMarker(marker.markerObj);
        marker.markerObj = createMarker(language);
      }
    }
    if (showLanguageNames) {
      tooltipLayout.redrawLines();
    }
  }

  function getIcon(language) {
    return L.divIcon({
      html: `<svg viewBox="0 0 16 16"><use href="/icons.svg#${families[language.ancestor_id].shape}" /></svg>`,
      iconSize: null,
    });
  }

  function getMarkerHtml(language) {
    return escape(language.name);
  }

  function getPopupHtml(language) {
    const familyName = families[language.ancestor_id]?.name;
    const link = `<a href="/languages/${language.id}">${escape(language.name)}</a>`;
    return familyName ? `${link}<br><small>${escape(familyName)}</small>` : link;
  }
</script>

<div>
  <div id="map" class="leaflet-map"></div>
</div>

<style lang="scss">
  div {
    width: 100%;
    height: 82vh;
  }
</style>
