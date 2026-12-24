const provenanceFields = [
  'id', 'sourceName', 'sourceIndex', 'sourceRecordId', 'kind', 'visible',
  'depth', 'groupPath', 'selected', 'exported', 'exportId', 'excludedReason',
];

function normalizeBounds(bounds) {
  if (bounds == null) return null;
  if (Array.isArray(bounds) && bounds.length === 4) {
    const [left, top, right, bottom] = bounds.map(Number);
    if (![left, top, right, bottom].every(Number.isFinite)) return bounds;
    return { x: left, y: top, width: right - left, height: bottom - top };
  }
  if (typeof bounds === 'object' &&
      ['x', 'y', 'width', 'height'].every(key => Number.isFinite(Number(bounds[key])))) {
    return {
      x: Number(bounds.x),
      y: Number(bounds.y),
      width: Number(bounds.width),
      height: Number(bounds.height),
    };
  }
  return bounds;
}

function comparableLayer(layer, { flattenedOpacity = false } = {}) {
  const comparable = Object.fromEntries(provenanceFields.map(key => [key, layer[key]]));
  // PSD2JSON exports use flattenOpacity=true: source alpha is baked into the
  // PNG, so Planner's source map must carry neutral opacity without rewriting
  // the original 0..255 provenance value in source-layer-inventory.json.
  comparable.opacity = flattenedOpacity ? 1 : layer.opacity;
  comparable.bounds = normalizeBounds(layer.bounds);
  return comparable;
}

export function validateSourceLayerMapping({ inventory, sourceMap, skeleton, atlasText, fileExists }) {
  if (!inventory || inventory.schemaVersion !== 1 || !Array.isArray(inventory.layers)) {
    throw new Error('invalid source-layer inventory');
  }
  if (!sourceMap || !Array.isArray(sourceMap.sourceLayers)) {
    throw new Error('missing source-layer-map sourceLayers');
  }
  const expectedMap = inventory.layers.filter(layer => layer.exported).map(layer => comparableLayer(layer, { flattenedOpacity: true }));
  const actualMap = sourceMap.sourceLayers.map(layer => comparableLayer(layer));
  if (JSON.stringify(expectedMap) !== JSON.stringify(actualMap)) {
    throw new Error('inventory and source-layer-map differ');
  }

  const attachments = [];
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'region' && typeof value.path === 'string') attachments.push(value.path);
    for (const child of Object.values(value)) visit(child);
  };
  visit(skeleton?.skins || {});
  const attachmentPaths = new Set(attachments);
  const atlasLines = new Set(String(atlasText || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean));
  const exportedIds = new Set();
  let mappedAttachmentCount = 0;
  let atlasRegionCount = 0;
  let pngCount = 0;

  for (const layer of inventory.layers) {
    if (!layer || typeof layer.id !== 'string' || typeof layer.exported !== 'boolean') {
      throw new Error('invalid source-layer inventory entry');
    }
    if (!layer.exported) {
      if (layer.exportId !== null || attachmentPaths.has(layer.id) ||
          atlasLines.has(layer.id) || fileExists('images/' + layer.id + '.png')) {
        throw new Error('excluded source layer leaked into generated assets: ' + layer.id);
      }
      continue;
    }
    if (typeof layer.exportId !== 'string' || !layer.exportId || exportedIds.has(layer.exportId)) {
      throw new Error('exported source layer has missing or duplicate exportId: ' + layer.id);
    }
    exportedIds.add(layer.exportId);
    if (!attachmentPaths.has(layer.exportId)) {
      throw new Error('exported source layer has no Spine region attachment: ' + layer.exportId);
    }
    mappedAttachmentCount += 1;
    if (!atlasLines.has(layer.exportId)) {
      throw new Error('exported source layer is missing atlas region: ' + layer.exportId);
    }
    atlasRegionCount += 1;
    const page = 'images/' + layer.exportId + '.png';
    if (!fileExists(page)) {
      throw new Error('exported source layer is missing PNG page: ' + page);
    }
    pngCount += 1;
  }
  if (exportedIds.size !== inventory.exportedLayerCount) {
    throw new Error('exported source layer count does not match mapping');
  }
  return {
    sourceLayerCount: inventory.layers.length,
    exportedLayerCount: exportedIds.size,
    excludedLayerCount: inventory.layers.length - exportedIds.size,
    mappedAttachmentCount,
    atlasRegionCount,
    pngCount,
  };
}
