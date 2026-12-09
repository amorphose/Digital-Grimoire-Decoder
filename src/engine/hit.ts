/** Pixel-accurate hit testing from an image's transparency. */
export class AlphaHitMask {
  private constructor(
    readonly width: number,
    readonly height: number,
    private readonly alpha: Uint8Array,
    private readonly threshold: number,
  ) {}

  static async fromUrl(url: string, threshold = 128): Promise<AlphaHitMask> {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return new AlphaHitMask(canvas.width, canvas.height, alpha, threshold);
  }

  /** x, y in the image's own pixels */
  hit(x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;
    return this.alpha[iy * this.width + ix] >= this.threshold;
  }
}
