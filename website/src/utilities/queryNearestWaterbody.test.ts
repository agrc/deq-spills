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
  const layerProperties = {
    capabilities: { query: { maxRecordCount: 2, supportsPagination: true } },
    objectIdField: 'OBJECTID',
  };
  const streamsFeatureLayer = {
    ...layerProperties,
    queryFeatures: mocks.queryStreams,
  } as unknown as __esri.FeatureLayer;
  const lakesFeatureLayer = {
    ...layerProperties,
    queryFeatures: mocks.queryLakes,
  } as unknown as __esri.FeatureLayer;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryStreams.mockReset();
    mocks.queryLakes.mockReset();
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
        orderByFields: ['OBJECTID'],
        start: 0,
        num: 2,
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

  it.each(['stream', 'lake'] as const)(
    'finds the nearest %s on a later page, including after an empty page',
    async (type) => {
      const farther = { type: 'farther' };
      const nearer = { type: 'nearer' };
      const query = type === 'stream' ? mocks.queryStreams : mocks.queryLakes;
      const otherQuery = type === 'stream' ? mocks.queryLakes : mocks.queryStreams;
      query
        .mockResolvedValueOnce({
          features: [{ attributes: { Permanent_Identifier: 'far' }, geometry: farther }],
          exceededTransferLimit: true,
        })
        .mockResolvedValueOnce({ features: [], exceededTransferLimit: true })
        .mockResolvedValueOnce({
          features: [{ attributes: { Permanent_Identifier: 'near', GNIS_Name: 'Nearest' }, geometry: nearer }],
          exceededTransferLimit: false,
        });
      otherQuery.mockResolvedValue({ features: [] });
      mocks.execute.mockImplementation((_, geometry) => (geometry === nearer ? 10 : 100));

      await expect(queryNearestWaterBody(point, streamsFeatureLayer, lakesFeatureLayer)).resolves.toEqual({
        distanceInFeet: 10,
        id: `${type}:near`,
        name: 'Nearest',
      });
      expect(query).toHaveBeenCalledTimes(3);
      expect(query).toHaveBeenNthCalledWith(1, expect.objectContaining({ start: 0, num: 2 }));
      expect(query).toHaveBeenNthCalledWith(2, expect.objectContaining({ start: 2, num: 2 }));
      expect(query).toHaveBeenNthCalledWith(3, expect.objectContaining({ start: 4, num: 2 }));
    },
  );

  it('propagates errors from later pages instead of returning incomplete results', async () => {
    const error = new Error('Page request failed');
    mocks.queryStreams
      .mockResolvedValueOnce({ features: [], exceededTransferLimit: true })
      .mockRejectedValueOnce(error);
    mocks.queryLakes.mockResolvedValue({ features: [] });

    await expect(queryNearestWaterBody(point, streamsFeatureLayer, lakesFeatureLayer)).rejects.toThrow(error);
  });

  it('rejects layers that cannot be paginated', async () => {
    const unsupportedLayer = {
      ...streamsFeatureLayer,
      capabilities: { query: { maxRecordCount: 2, supportsPagination: false } },
    } as unknown as __esri.FeatureLayer;
    mocks.queryLakes.mockResolvedValue({ features: [] });

    await expect(queryNearestWaterBody(point, unsupportedLayer, lakesFeatureLayer)).rejects.toThrow(
      'Waterbody layer does not support paginated queries.',
    );
    expect(mocks.queryStreams).not.toHaveBeenCalled();
  });
});
