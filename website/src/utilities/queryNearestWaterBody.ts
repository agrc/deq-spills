import * as geodeticDistanceOperator from '@arcgis/core/geometry/operators/geodeticDistanceOperator';

export type NearestWaterBody = {
  distanceInFeet: number;
  id: string;
  name: string | null;
};

// 5 miles
const searchDistanceInFeet = 26400;

async function queryWaterBodies(
  point: __esri.Point,
  layer: __esri.FeatureLayer,
  type: 'stream' | 'lake',
): Promise<NearestWaterBody[]> {
  const queryCapabilities = layer.capabilities?.query;
  const pageSize = queryCapabilities?.maxRecordCount;
  if (!queryCapabilities?.supportsPagination || !pageSize || !layer.objectIdField) {
    throw new Error('Waterbody layer does not support paginated queries.');
  }

  const candidates: NearestWaterBody[] = [];
  let start = 0;
  let hasMore = false;

  do {
    const result = await layer.queryFeatures({
      geometry: point,
      spatialRelationship: 'intersects',
      distance: searchDistanceInFeet,
      units: 'feet',
      returnGeometry: true,
      outFields: ['Permanent_Identifier', 'GNIS_Name'],
      where: '1=1',
      orderByFields: [layer.objectIdField],
      start,
      num: pageSize,
    });

    candidates.push(
      ...result.features.map((feature) => ({
        distanceInFeet: Math.round(
          geodeticDistanceOperator.execute(point, feature.geometry!, {
            unit: 'feet',
          }),
        ),
        id: `${type}:${feature.attributes.Permanent_Identifier}`,
        name: feature.attributes.GNIS_Name ?? null,
      })),
    );
    hasMore = result.exceededTransferLimit;
    // Spatial filtering can yield short or empty pages even when more results exist.
    start += pageSize;
  } while (hasMore);

  return candidates;
}

export async function queryNearestWaterBody(
  point: __esri.Point,
  streamsFeatureLayer: __esri.FeatureLayer,
  lakesFeatureLayer: __esri.FeatureLayer,
): Promise<NearestWaterBody | null> {
  if (!geodeticDistanceOperator.isLoaded()) {
    await geodeticDistanceOperator.load();
  }

  const [streamCandidates, lakeCandidates] = await Promise.all([
    queryWaterBodies(point, streamsFeatureLayer, 'stream'),
    queryWaterBodies(point, lakesFeatureLayer, 'lake'),
  ]);

  const candidates = [...streamCandidates, ...lakeCandidates];

  if (candidates.length === 0) {
    return null;
  }

  return candidates.sort((a, b) => a.distanceInFeet - b.distanceInFeet)[0]!;
}
