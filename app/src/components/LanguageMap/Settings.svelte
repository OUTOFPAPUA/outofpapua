<script>
  import { getContext } from 'svelte';
  const preferences = getContext('preferences');

  export let baseMap;
  export let showLanguageNames;
</script>

<label>
  Base map:
  <select
    bind:value={baseMap}
    on:change={() => preferences.update({ baseMap })}
  >
    <option value="esri-gray-canvas">Gray Canvas</option>
    <option value="esri-shaded-relief">Shaded Relief</option>
    <option value="esri-topo">Topographic</option>
  </select>
</label>
<label>
  <input type="checkbox" bind:checked={showLanguageNames} />&nbsp;Show language names
</label>

<style lang="scss">
  label {
    margin-block-end: 6px;
  }
</style>
