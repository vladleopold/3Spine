const provenanceFields = [
  'id', 'sourceName', 'sourceIndex', 'sourceRecordId', 'kind', 'visible',
  'opacity', 'depth', 'groupPath', 'selected', 'exported', 'exportId', 'excludedReason',
];

function comparableLayer(layer) {
  return Object.fromEntries(provenanceFields.map(key => [key, layer[key]]));
}

export function validateSourceLayerMapping({ inventory, sourceMap, skeleton, atlasText, fileExists }) {
  if (!inventory || inventory.schemaVersion !== 1 || !Array.isArray(inventory.layers)) {
    throw new Error('invalid source-layer inventory');
  }
  if (!sourceMap || !Array.isArray(sourceMap.sourceLayers)) {
    throw new Error('missing source-layer-map sourceLayers');
  }
  const expectedMap = inventory.layers.filter(layer => layer.exported).map(comparableLayer);
  const actualMap = sourceMap.sourceLayers.map(comparableLayer);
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
      if (layer.exportId !== null || attachmentPaths.has(layer.exportId) ||
          atlasLines.has(layer.exportId) || (typeof layer.exportId === 'string' && fileExists('images/' + layer.exportId + '.png'))) {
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
