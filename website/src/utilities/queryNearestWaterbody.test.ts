import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryNearestWaterBody } from './queryNearestWaterBody';

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  isLoaded: vi.fn(),
  load: vi.fn(),
  queryStreams: vi.fn(),
  queryLakes: vi.fn(),
}));

vi.mock('@arcgis/core/geometry/operators/geodeticDistanceOperator', () => mocks);

describe('queryNearestWaterBody', () => {
  const point = { spatialReference: { wkid: 3857 }, type: 'point' } as unknown as __esri.Point;
  const streamsFeatureLayer = { queryFeatures: mocks.queryStreams } as unknown as __esri.FeatureLayer;
  const lakesFeatureLayer = { queryFeatures: mocks.queryLakes } as unknown as __esri.FeatureLayer;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isLoaded.mockReturnValue(true);
  });

  it('queries streams, lakes, and rivers and returns the closest candidate', async () => {
    const streamGeometry = { type: 'polyline' } as unknown as __esri.Polyline;
    const lakeGeometry = { type: 'polygon' } as unknown as __esri.Polygon;

    mocks.queryStreams.mockResolvedValue({
      features: [
        {
          attributes: { Permanent_Identifier: 123, GNIS_Name: 'Dry Creek' },
          geometry: streamGeometry,
        },
      ],
    });
    mocks.queryLakes.mockResolvedValue({
      features: [
        {
          attributes: { Permanent_Identifier: 789, GNIS_Name: 'Great Lake' },
          geometry: lakeGeometry,
        },
      ],
    });
    mocks.execute.mockImplementation((_, geometry: __esri.Geometry) =>
      geometry === streamGeometry ? 42 : geometry === lakeGeometry ? 12 : 100,
    );

    const result = await queryNearestWaterBody(point, streamsFeatureLayer, lakesFeatureLayer);

    expect(result).toEqual({
      distanceInFeet: 12,
      id: 'lake:789',
      name: 'Great Lake',
    });
    expect(mocks.queryStreams).toHaveBeenCalledWith(
      expect.objectContaining({
        distance: 26400,
        geometry: point,
        outFields: ['Permanent_Identifier', 'GNIS_Name'],
        returnGeometry: true,
        spatialRelationship: 'intersects',
        units: 'feet',
        where: '1=1',
      }),
    );
    expect(mocks.queryLakes).toHaveBeenCalledWith(
      expect.objectContaining({
        outFields: ['Permanent_Identifier', 'GNIS_Name'],
      }),
    );
  });

  it('returns null when no candidates are found', async () => {
    mocks.queryStreams.mockResolvedValue({ features: [] });
    mocks.queryLakes.mockResolvedValue({ features: [] });

    await expect(queryNearestWaterBody(point, streamsFeatureLayer, lakesFeatureLayer)).resolves.toBeNull();
  });
});
