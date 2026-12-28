import type * as THREE from 'three';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import type { NearBase } from './nearGround';
import type { RegionNet } from './regionNet';
import { dressRegion } from './regionProps';
import { TrailCourse } from './trailCourse';
import type { NavWay } from './worldTypes';

type Dressed = { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] };
type Top = (x: number, z: number) => number;
/** A finished course: here only for the compiler, so that `super` may be called below */
declare class Course extends TrailCourse<any> {
  mapId: TrailCourse['mapId']; title: string; dem: TrailCourse['dem']; pines: number; snowLine: number;
  height(x: number, z: number): number;
  biome(x: number, z: number, y: number, slope: number, b: Biome): void;
  shape(x: number, z: number, out: NearBase): void;
  cover(x: number, z: number, y: number): number;
  campGap(x: number, z: number): number;
  decorate(group: THREE.Group, top: Top, water: THREE.Material): Dressed;
  detail?(x: number, z: number, h: number, d: number): number;
  crag?(x: number, z: number): boolean;
}

/**
 * Turns a course into a region: the same ground, plants and weather, but with a network of roads, a river across it and
 * places to rebuild (see RegionNet) instead of one way round. The course gets its net as an argument.
 */
export function regional<B extends abstract new (...a: any[]) => TrailCourse<any>>(Base: B): B {
  abstract class Regional extends (Base as unknown as abstract new (...a: any[]) => Course) {
    private get n(): RegionNet { return this.net as RegionNet; }
    get fineWhere(): string { return this.n.fineWhere; }
    get ways(): NavWay[] { return this.n.ways; }
    rivers(): Array<{ w: number; pts: number[] }> { return [{ w: 14, pts: this.n.river.pts.filter((_, i) => i % 3 === 0).flatMap((p) => [p.x, p.z]) }]; }
    /** Where trucks are mended and refuelled */
    stations(): string[] { return this.n.stations(); }
    override open(s: number): boolean { return this.n.open(s); }
    override campGap(x: number, z: number): number { return this.n.campGap(x, z); }
    override height(x: number, z: number): number { return this.n.carve(x, z, super.height(x, z)); }
    override biome(x: number, z: number, y: number, slope: number, b: Biome): void { super.biome(x, z, y, slope, b); this.n.biome(x, z, b); }
    override shape(x: number, z: number, o: NearBase): void { super.shape(x, z, o); this.n.shape(x, z, o); }
    override detail(x: number, z: number, h: number, d: number): number { return this.n.detail(x, z, super.detail ? super.detail(x, z, h, d) : h); }
    override cover(x: number, z: number, y: number): number { return this.n.grows(x, z) ? super.cover(x, z, y) : 0; }
    override crag(x: number, z: number): boolean { return this.n.grows(x, z) && this.campGap(x, z) > 9 && (super.crag?.(x, z) ?? true); }
    override mapData(): KonyaaltiMapJson { return this.n.mapData(); }
    /** What the course itself puts there: plants, stones, ice */
    protected scenery(group: THREE.Group, top: Top, water: THREE.Material): Dressed { return super.decorate(group, top, water); }
    override decorate(group: THREE.Group, top: Top, water: THREE.Material): Dressed {
      const a = this.scenery(group, top, water), d = dressRegion(this, this.n, group, top, water);
      this.n.dressed(d);
      return { geos: [...a.geos, ...d.geos], mats: [...a.mats, ...d.mats], textures: [...a.textures, ...d.textures] };
    }
  }
  return Regional as unknown as B;
}
