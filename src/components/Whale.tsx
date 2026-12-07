"use client";

import { useEffect, useRef } from "react";
import styles from "./Whale.module.css";

type FrameRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

type SpriteFrame = {
  frame: FrameRect;
  rotated: false;
  spriteSourceSize: FrameRect;
  sourceSize: { w: number; h: number };
  duration: number;
};

type SpriteAtlas = {
  frames: Record<string, SpriteFrame>;
  animations: { animation: string[] };
};

const WHALE_TINT = "rgba(0, 78, 131, 0.18)";
const FOLLOW_SMOOTHING_MS = 1800;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFrameRect(value: unknown): value is FrameRect {
  return isRecord(value) &&
    typeof value.x === "number" && Number.isFinite(value.x) &&
    typeof value.y === "number" && Number.isFinite(value.y) &&
    typeof value.w === "number" && Number.isFinite(value.w) && value.w > 0 &&
    typeof value.h === "number" && Number.isFinite(value.h) && value.h > 0;
}

function isSpriteFrame(value: unknown): value is SpriteFrame {
  return isRecord(value) &&
    isFrameRect(value.frame) &&
    value.rotated === false &&
    isFrameRect(value.spriteSourceSize) &&
    isRecord(value.sourceSize) &&
    typeof value.sourceSize.w === "number" && Number.isFinite(value.sourceSize.w) &&
    typeof value.sourceSize.h === "number" && Number.isFinite(value.sourceSize.h) &&
    typeof value.duration === "number" && Number.isFinite(value.duration) && value.duration > 0;
}

function isSpriteAtlas(value: unknown): value is SpriteAtlas {
  if (!isRecord(value)) return false;
  const frames = value.frames;
  const animations = value.animations;
  if (!isRecord(frames) || !isRecord(animations)) return false;
  const animation = animations.animation;
  return Array.isArray(animation) && animation.length > 0 &&
    animation.every((name) => typeof name === "string" && isSpriteFrame(frames[name]));
}

export default function Whale() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const whaleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas) return;
    if (!context) {
      console.error("Could not create the whale canvas context.");
      return;
    }

    const controller = new AbortController();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let disposed = false;
    let animationId = 0;
    let image: HTMLImageElement | null = null;
    let frames: SpriteFrame[] = [];
    let currentFrameIndex = 0;
    let startTime: number | null = null;
    let totalDuration = 0;

    const drawFrame = (frameIndex: number) => {
      const currentImage = image;
      const spriteFrame = frames[frameIndex];
      if (!currentImage || !spriteFrame) return;

      const { frame, spriteSourceSize, sourceSize } = spriteFrame;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;

      const scale = Math.min(width / sourceSize.w, height / sourceSize.h);
      const frameWidth = sourceSize.w * scale;
      const frameHeight = sourceSize.h * scale;
      const offsetX = (width - frameWidth) / 2;
      const offsetY = (height - frameHeight) / 2;

      context.clearRect(0, 0, width, height);
      context.drawImage(
        currentImage,
        frame.x,
        frame.y,
        frame.w,
        frame.h,
        offsetX + spriteSourceSize.x * scale,
        offsetY + spriteSourceSize.y * scale,
        spriteSourceSize.w * scale,
        spriteSourceSize.h * scale,
      );
      context.globalCompositeOperation = "source-atop";
      context.fillStyle = WHALE_TINT;
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "source-over";
    };

    const resizeCanvas = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const pixelRatio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      drawFrame(currentFrameIndex);
    };

    const animate = (timestamp: number) => {
      if (startTime === null) startTime = timestamp;
      let elapsed = (timestamp - startTime) % totalDuration;
      let frameIndex = 0;
      while (frameIndex < frames.length - 1 && elapsed >= frames[frameIndex].duration) {
        elapsed -= frames[frameIndex].duration;
        frameIndex += 1;
      }

      if (frameIndex !== currentFrameIndex) {
        currentFrameIndex = frameIndex;
        drawFrame(frameIndex);
      }
      animationId = requestAnimationFrame(animate);
    };

    const loadImage = () => new Promise<HTMLImageElement>((resolve, reject) => {
      const spriteImage = new Image();
      spriteImage.onload = () => resolve(spriteImage);
      spriteImage.onerror = () => reject(new Error("Could not load the whale sprite sheet."));
      spriteImage.src = "/img/whale_w_a_hat_spritesheet.png";
    });

    const loadAtlas = async (): Promise<SpriteAtlas> => {
      const response = await fetch("/img/whale_w_a_hat_spritesheet.json", { signal: controller.signal });
      if (!response.ok) throw new Error(`Could not load the whale sprite atlas (${response.status}).`);
      const data: unknown = await response.json();
      if (!isSpriteAtlas(data)) throw new Error("The whale sprite atlas has an unsupported format.");
      return data;
    };

    const resizeObserver = new ResizeObserver(resizeCanvas);
    resizeObserver.observe(canvas);
    resizeCanvas();

    void Promise.all([loadAtlas(), loadImage()])
      .then(([atlas, spriteImage]) => {
        if (disposed) return;
        image = spriteImage;
        frames = atlas.animations.animation.map((name) => atlas.frames[name]);
        totalDuration = frames.reduce((duration, frame) => duration + frame.duration, 0);
        currentFrameIndex = 0;
        drawFrame(0);
        if (!reducedMotion) animationId = requestAnimationFrame(animate);
      })
      .catch((error: unknown) => {
        if (!disposed) console.error("Could not initialize the whale animation.", error);
      });

    return () => {
      disposed = true;
      controller.abort();
      cancelAnimationFrame(animationId);
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    const whale = whaleRef.current;
    if (!whale || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const container = whale.parentElement;
    if (!container) return;

    const clamp = (value: number, min: number, max: number) =>
      Math.max(min, Math.min(max, value));
    const getLimits = () => {
      const bounds = container.getBoundingClientRect();
      const maxX = Math.max(0, bounds.width - whale.offsetWidth);
      const minY = bounds.height * 0.2;
      const maxY = Math.max(minY, Math.min(bounds.height * 0.78, bounds.height - whale.offsetHeight));
      return { bounds, maxX, minY, maxY };
    };

    let { bounds, maxX, minY, maxY } = getLimits();
    let x = bounds.width * 0.15;
    let y = bounds.height * 0.25;
    let targetX = x;
    let targetY = y;
    let cursorX = x + whale.offsetWidth / 2;
    let hasPointer = false;
    let facingLeft = false;
    let previousTime = performance.now();
    let animationId = 0;

    whale.style.left = "0px";
    whale.style.top = "0px";

    const updateTarget = (event: PointerEvent) => {
      ({ bounds, maxX, minY, maxY } = getLimits());
      cursorX = event.clientX - bounds.left;
      targetY = clamp(event.clientY - bounds.top - whale.offsetHeight / 2, minY, maxY);
      hasPointer = true;
    };

    const resizeObserver = new ResizeObserver(() => {
      ({ bounds, maxX, minY, maxY } = getLimits());
      x = clamp(x, 0, maxX);
      y = clamp(y, minY, maxY);
      targetX = clamp(targetX, 0, maxX);
      targetY = clamp(targetY, minY, maxY);
    });
    resizeObserver.observe(container);
    resizeObserver.observe(whale);
    container.addEventListener("pointermove", updateTarget);

    const followCursor = (timestamp: number) => {
      const delta = Math.min(timestamp - previousTime, 100);
      previousTime = timestamp;
      const easing = 1 - Math.exp(-delta / FOLLOW_SMOOTHING_MS);
      if (hasPointer) {
        const centerX = x + whale.offsetWidth / 2;
        if (cursorX < centerX - 3) facingLeft = true;
        else if (cursorX > centerX + 3) facingLeft = false;
        targetX = clamp(cursorX - (facingLeft ? 0 : whale.offsetWidth), 0, maxX);
      }
      x += (targetX - x) * easing;
      y += (targetY - y) * easing;

      whale.style.transform = `translate3d(${x}px, ${y}px, 0) scaleX(${facingLeft ? -1 : 1})`;
      animationId = requestAnimationFrame(followCursor);
    };
    animationId = requestAnimationFrame(followCursor);

    return () => {
      cancelAnimationFrame(animationId);
      container.removeEventListener("pointermove", updateTarget);
      resizeObserver.disconnect();
    };
  }, []);

  return (
    <div ref={whaleRef} className={styles.whale} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.sprite} />
    </div>
  );
}
