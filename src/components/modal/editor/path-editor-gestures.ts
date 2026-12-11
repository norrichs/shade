/**
 * Pointer and wheel gestures for a `PathEditor` viewport.
 *
 * - pinch (arrives as `ctrl+wheel`) or Ctrl/Cmd+wheel zooms about the cursor;
 * - plain wheel / two-finger scroll pans, and never scrolls the floater behind;
 * - Space+drag and middle-button drag pan.
 *
 * A plain drag on empty canvas is deliberately left alone: clicks on the curve
 * insert points, and later features (shape templates) use canvas drags.
 */
import type { Point } from './path-editor-view';

/** Where Space would type a character, so it must not start a pan. */
export const isTypingTarget = (target: EventTarget | null): boolean => {
	if (!target) return false;
	const element = target as { tagName?: string; isContentEditable?: boolean };
	if (element.isContentEditable) return true;
	return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName ?? '');
};

/**
 * A pinch sends many small deltas; a mouse notch sends one large one. The
 * exponential keeps pinches smooth and the clamp stops a notch over-zooming.
 */
export const wheelZoomFactor = (deltaY: number): number =>
	Math.min(1.25, Math.max(0.8, Math.exp(-deltaY * 0.01)));

const LINE_PX = 16;

export type ViewportGestureHandlers = {
	onZoomAt: (factor: number, screen: Point) => void;
	onPanBy: (dx: number, dy: number) => void;
	/** Space is held over the viewport: the next primary drag pans. */
	onPanModeChange: (panning: boolean) => void;
};

export const viewportGestures = (node: HTMLElement, initial: ViewportGestureHandlers) => {
	let handlers = initial;
	let hovering = false;
	let spaceHeld = false;
	let drag: { pointerId: number; x: number; y: number } | null = null;

	const localPoint = (event: MouseEvent): Point => {
		const rect = node.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	};

	const setSpace = (held: boolean) => {
		if (spaceHeld === held) return;
		spaceHeld = held;
		handlers.onPanModeChange(held);
	};

	const onWheel = (event: WheelEvent) => {
		event.preventDefault();
		const unit = event.deltaMode === 1 ? LINE_PX : 1;
		if (event.ctrlKey || event.metaKey) {
			handlers.onZoomAt(wheelZoomFactor(event.deltaY * unit), localPoint(event));
		} else {
			handlers.onPanBy(-event.deltaX * unit, -event.deltaY * unit);
		}
	};

	const onPointerDown = (event: PointerEvent) => {
		const middle = event.button === 1;
		const spacePan = event.button === 0 && spaceHeld;
		if (!middle && !spacePan) return;
		event.preventDefault();
		event.stopPropagation();
		node.setPointerCapture(event.pointerId);
		drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
	};

	const onPointerMove = (event: PointerEvent) => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		handlers.onPanBy(event.clientX - drag.x, event.clientY - drag.y);
		drag = { ...drag, x: event.clientX, y: event.clientY };
	};

	const endDrag = (event: PointerEvent) => {
		if (!drag || event.pointerId !== drag.pointerId) return;
		drag = null;
		if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
	};

	// Middle-click would otherwise start the browser's autoscroll.
	const onAuxDown = (event: MouseEvent) => {
		if (event.button === 1) event.preventDefault();
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.code !== 'Space' || !hovering || isTypingTarget(event.target)) return;
		event.preventDefault();
		setSpace(true);
	};
	const onKeyUp = (event: KeyboardEvent) => {
		if (event.code === 'Space') setSpace(false);
	};
	const onEnter = () => (hovering = true);
	const onLeave = () => {
		hovering = false;
		if (!drag) setSpace(false);
	};
	const onBlur = () => setSpace(false);

	node.addEventListener('wheel', onWheel, { passive: false });
	node.addEventListener('pointerdown', onPointerDown, { capture: true });
	node.addEventListener('pointermove', onPointerMove);
	node.addEventListener('pointerup', endDrag);
	node.addEventListener('pointercancel', endDrag);
	node.addEventListener('mousedown', onAuxDown);
	node.addEventListener('pointerenter', onEnter);
	node.addEventListener('pointerleave', onLeave);
	window.addEventListener('keydown', onKeyDown);
	window.addEventListener('keyup', onKeyUp);
	window.addEventListener('blur', onBlur);

	return {
		update(next: ViewportGestureHandlers) {
			handlers = next;
		},
		destroy() {
			node.removeEventListener('wheel', onWheel);
			node.removeEventListener('pointerdown', onPointerDown, { capture: true });
			node.removeEventListener('pointermove', onPointerMove);
			node.removeEventListener('pointerup', endDrag);
			node.removeEventListener('pointercancel', endDrag);
			node.removeEventListener('mousedown', onAuxDown);
			node.removeEventListener('pointerenter', onEnter);
			node.removeEventListener('pointerleave', onLeave);
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('keyup', onKeyUp);
			window.removeEventListener('blur', onBlur);
		}
	};
};
