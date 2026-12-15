<script>
  import 'leaflet.fullscreen';
  import 'leaflet.fullscreen/Control.FullScreen.css';
  import 'leaflet/dist/leaflet.css';
  import L from 'leaflet';
  import baseMaps from '$lib/basemaps.json';
  import hexAlpha from 'hex-alpha';
  import tooltipLayout from '$lib/tooltip_layout';
  import { escapeHtml as escape, formatReflexIpa, truncateGloss } from '$lib/util';
  import { getBounds } from '$lib/leaflet';
  import { getContext, onDestroy, onMount } from 'svelte';
  import { maxZoom } from '$lib/preferences';
  import { yiq } from 'yiq';

  const maxGlossLength = 25;

  export let languages;
  export let families;
  export let languageMarkers;
  export let baseMap;
  export let view;
  export let markerType;
  export let showLanguage;
  export let showGloss;
  export let headwordDisplay;
  export let lineLength;
  export let colorBy;
  export let colorOriginLanguage;
  export let colors;
  const ipaFunctions = getContext('ipaFunctions');

  const languageMarkersById = {};
  for (const lm of languageMarkers) {
    const { id } = lm.language;
    if (!(id in languageMarkersById)) {
      languageMarkersById[id] = [];
    }
    languageMarkersById[id].push(lm);
    for (const marker of lm.markers) {
      marker.originClass = getOriginClass(marker.entries);
      if (marker.originClass === 'borrowed') {
        marker.originLanguageClass = getOriginLanguageClass(marker.entries);
      }
    }
  }

  let map;
  let layer;

  $: if (map && baseMap) {
    const selectedBaseMap = baseMaps[baseMap] ?? baseMaps['esri-gray-canvas'];
    layer?.remove();
    layer = L.tileLayer(selectedBaseMap.url, {
      attribution: selectedBaseMap.attribution,
    }).addTo(map);
  }

  $: updateMarkers(markerType, showLanguage, showGloss, headwordDisplay, lineLength, colorBy, colorOriginLanguage);
  $: cssVars = getCssVars(colors, colorBy, colorOriginLanguage);

  onMount(() => {
    map = L.map('map', {
      // closePopupOnClick: false,
      fullscreenControl: true,
      maxZoom,
      scrollWheelZoom: false,
      zoomDelta: 0.5,
      zoomSnap: 0.5,
    });

    if (view) {
      setView(view);
    } else {
      map.fitBounds(getBounds(Object.values(languages)));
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
    });
  }

  function initializeMarkers() {
    for (const lm of languageMarkers.filter(({ language }) => language.selected)) {
      for (const marker of lm.markers) {
        removeMarker(marker.markerObj);
        marker.markerObj = haveSelectedEntry(marker)
          ? createMarker(lm, marker)
          : null;
      }
    }
    if (markerType === 'point-label') {
      tooltipLayout.setLineLength(lineLength);
    }
  }

  function updateMarkers() {
    if (map) {
      initializeMarkers();
      if (markerType === 'point-label') {
        tooltipLayout.redrawLines();
      } else {
        tooltipLayout.removeAllPolyline(map);
      }
    }
  }

  function createMarker(lm, marker) {
    setColorVar(marker);
    const markerObj = L.marker(lm.language.location, {
      icon: getIcon(lm, marker),
    }).addTo(map);

    const markerDom = markerObj._icon;
    if (markerType === 'label') { // div
      markerDom.style.color = `var(--${marker.colorVar}-text)`;
      markerDom.style.backgroundColor = `var(--${marker.colorVar}-marker)`;
    } else { // svg
      markerDom.style.color = `var(--${marker.colorVar})`;
    }

    if (markerType === 'point-label') {
      markerObj.bindTooltip(getMarkerHtml(lm, marker), {
        className: 'marker',
      });
      tooltipLayout.resetMarker(markerObj);
      const labelDom = markerObj.getTooltip()._container;
      labelDom.style.color = `var(--${marker.colorVar}-text)`;
      labelDom.style.backgroundColor = `var(--${marker.colorVar}-marker)`;
    }
    return markerObj;
  }

  function removeMarker(markerObj) {
    if (markerObj) {
      markerObj.remove();
      tooltipLayout.deleteMarker(markerObj);
    }
  }

  function haveSelectedEntry(marker) {
    return marker.entries.some((v) => v.selected);
  }

  export function updateLanguage(id, skipRedraw) {
    for (const lm of languageMarkersById[id]) {
      for (const marker of lm.markers) {
        removeMarker(marker.markerObj);
        marker.markerObj = lm.language.selected && haveSelectedEntry(marker)
          ? createMarker(lm, marker)
          : null;
      }
    }
    if (!skipRedraw && markerType === 'point-label') {
      tooltipLayout.redrawLines();
    }
  }

  export function updateFamily(id) {
    for (const { language } of languageMarkers) {
      if (language.ancestor_id === id) {
        updateLanguage(language.id, true);
      }
    }
    if (markerType === 'point-label') {
      tooltipLayout.redrawLines();
    }
  }

  export function setView({ latLng, zoom }) {
    map.setView(L.latLng(latLng), zoom);
  }

  export function getView() {
    const latLng = map.getCenter();
    return {
      latLng: [latLng.lat, latLng.lng],
      zoom: map.getZoom(),
    };
  }

  function getIcon(lm, marker) {
    if (markerType === 'label') {
      return L.divIcon({
        html: getMarkerHtml(lm, marker),
        className: 'marker',
        iconSize: null,
      });
    } else {
      return L.divIcon({
        html: `<svg viewBox="0 0 16 16"><use href="/icons.svg#${families[lm.language.ancestor_id].shape}" /></svg>`,
        iconSize: null,
      });
    }
  }

  function getMarkerHtml(lm, marker) {
    const { language } = lm;
    const html = getEntriesHtml(marker);
    return showLanguage ? (escape(language.name) + ' ' + html) : html;
  }

  function getEntriesHtml(marker) {
    const selected = marker.entries.filter((entry) => entry.selected);
    const headwords = [];
    const headwordMap = {};
    for (const entry of selected) {
      const headwordHtml = getHeadwordHtml(entry);
      let headwordObj;
      if (headwordHtml in headwordMap) {
        headwordObj = headwordMap[headwordHtml];
      } else {
        headwordObj = {
          headword: headwordHtml,
          glosses: [],
          glossMap: {},
        };
        headwordMap[headwordHtml] = headwordObj;
        headwords.push(headwordObj);
      }

      if (showGloss) {
        const { glosses, glossMap } = headwordObj;
        for (const obj of maybeGlosses(entry.senses)) {
          const { gloss, truncated } = obj;
          if (gloss in glossMap) {
            // show without … if any gloss exists without it
            glossMap[gloss].truncated = Boolean(truncated & glossMap[gloss].truncated);
          } else {
            glosses.push(obj);
            glossMap[gloss] = obj;
          }
        }
      }
    }

    if (showGloss) {
      // eslint-disable-next-line arrow-body-style
      return headwords.map(({ headword, glosses }) => {
        return glosses.length
          ? `<em>${headword}</em> ‘${joinGlosses(glosses)}’`
          : `<em>${headword}</em>`;
      }).join(', ');
    } else {
      return headwords.map(({ headword }) => `<em>${headword}</em>`).join(', ');
    }
  }

  function maybeGlosses(senses) {
    const senseGlosses = senses.map(({ glosses }) => glosses?.[0]?.txt[0])
      .filter((gloss) => gloss);
    return senseGlosses.length
      ? senseGlosses.map((gloss) => truncateGloss(gloss, maxGlossLength))
      : [];
  }

  function joinGlosses(glosses) {
    return glosses.map(({ gloss, truncated }) => truncated ? gloss + '…' : gloss).join(', ');
  }

  function getHeadwordHtml({ headword, headword_ipa, ipa_conversion_rule, reflex }) {
    if (headwordDisplay === 'plain') {
      return escape(headword_ipa ?? headword);
    } else {
      const convert = ipaFunctions[ipa_conversion_rule] ?? ((v) => v);
      const [before, reflexProper, after] = formatReflexIpa(reflex, headword_ipa ?? headword, convert);

      return headwordDisplay === 'reflex-only'
        ? escape(reflexProper)
        : `${escape(before)}<strong>${escape(reflexProper)}</strong>${escape(after)}`;
    }
  }

  function setColorVar(marker) {
    if (colorBy === 'origin') {
      if (colorOriginLanguage) {
        marker.colorVar = marker.originLanguageClass || marker.originClass;
      } else {
        marker.colorVar = marker.originClass;
      }
    } else {
      marker.colorVar = `set-${marker.entries[0].set_id}`;
    }
  }

  function getOriginClass(entries) {
    const origins = new Set(entries.map((v) => v.origin).filter((v) => v));
    if (origins.size === 1) {
      const [singleOrigin] = [...origins];
      if (singleOrigin) {
        return singleOrigin;
      }
    }
    return 'unspecified';
  }

  function getOriginLanguageClass(entries) {
    const originLanguageClasses = new Set(entries.map((v) => v.origin_language_class).filter((v) => v));
    if (originLanguageClasses.size === 1) {
      const [originLanguageClass] = [...originLanguageClasses];
      return originLanguageClass;
    }
    return null;
  }

  function getCssVars(colors) {
    let vars;
    if (colorBy === 'origin') {
      vars = Object.entries(colors.origin).map(([key, value]) => getCssVarsForColor(key, value));
      if (colorOriginLanguage) {
        vars = vars.concat(
          Object.entries(colors.originLanguage).map(([key, value]) => getCssVarsForColor(key, value))
        );
      }
    } else {
      vars = Object.entries(colors.set).map(([key, value]) => getCssVarsForColor(`set-${key}`, value));
    }
    return [].concat(...vars).join(';');
  }

  function getCssVarsForColor(name, color) {
    const vars = [];
    const withAlpha = hexAlpha(color, 0.75);
    vars.push(`--${name}:${withAlpha}`);
    if (color === '#000000') {
      vars.push(`--${name}-marker:#ffffff`);
      vars.push(`--${name}-text:#000000`);
    } else {
      vars.push(`--${name}-marker:${withAlpha}`);
      vars.push(`--${name}-text:${yiq(color)}`);
    }
    return vars;
  }
</script>

<div style={cssVars}>
  <div id="map" class="leaflet-map"></div>
</div>

<style lang="scss">
  div {
    width: 100%;
    height: 82vh;
  }
</style>
