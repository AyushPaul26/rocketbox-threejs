import type { BufferGeometry, Material, Object3D, Texture } from 'three';

/**
 * The GPU resources one loaded glTF owns. SkeletonUtils.clone shares
 * geometries, materials and textures between an avatar and its clones, so the
 * set is reference counted: it is freed when the last handle lets go.
 */
export class SharedResources {
  readonly geometries = new Set<BufferGeometry>();
  readonly materials = new Set<Material>();
  readonly textures = new Set<Texture>();
  private users = 0;
  private freed = false;

  static collect(root: Object3D): SharedResources {
    const res = new SharedResources();
    root.traverse((object) => {
      const { geometry, material } = object as Object3D & {
        geometry?: BufferGeometry;
        material?: Material | Material[];
      };
      if (geometry?.isBufferGeometry) res.geometries.add(geometry);
      if (!material) return;
      for (const m of Array.isArray(material) ? material : [material]) {
        res.materials.add(m);
        for (const texture of texturesOf(m)) res.textures.add(texture);
      }
    });
    return res;
  }

  /** Counts one more handle that uses these resources. */
  retain(): this {
    if (this.freed) throw new Error('rocketbox-threejs: these avatar resources were already disposed');
    this.users += 1;
    return this;
  }

  /** Lets go of one handle; frees everything when it was the last. */
  release(): void {
    if (this.freed || this.users === 0) return;
    this.users -= 1;
    if (this.users > 0) return;
    this.freed = true;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) {
      t.dispose();
      closeBitmap(t);
    }
  }

  get disposed(): boolean {
    return this.freed;
  }
}

/**
 * Frees the decoded image behind a texture: GLTFLoader decodes into
 * ImageBitmaps in browsers that have them, and those hold memory until
 * closed, beyond the GPU copy that `dispose()` frees. Called only on the
 * final release, when nothing renders the texture any more.
 */
function closeBitmap(texture: Texture): void {
  const data = (texture.source?.data ?? texture.image) as { close?: () => void } | null | undefined;
  if (data && typeof data.close === 'function') data.close();
}

/** Every texture a material holds, in any slot (map, normalMap, uniforms, …). */
export function texturesOf(material: Material): Texture[] {
  const found: Texture[] = [];
  const visit = (value: unknown): void => {
    if (value && typeof value === 'object' && (value as Texture).isTexture) found.push(value as Texture);
  };
  for (const value of Object.values(material)) visit(value);
  const uniforms = (material as Material & { uniforms?: Record<string, { value: unknown }> }).uniforms;
  if (uniforms) for (const u of Object.values(uniforms)) visit(u?.value);
  return found;
}
