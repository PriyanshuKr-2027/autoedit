import React from 'react';
import { motion } from 'framer-motion';
import * as LucideIcons from 'lucide-react';
import { MotionGraphicElement } from '../../shared/types/motionGraphic';
import { getVariantsForElement, containerStyles } from '../utils/motionGraphicAnimations';

interface MGElementProps {
  element: MotionGraphicElement;
  phase: 'hidden' | 'visible' | 'loop' | 'exit';
  canvasHeight: number;
}

export default function MGElement({ element, phase, canvasHeight }: MGElementProps) {
  const scaleFactor = canvasHeight / 1080;

  // Resolve presets
  const entryPreset = element.entryAnimation?.preset || 'fade';
  const loopPreset = element.loopAnimation?.preset || 'none';
  const exitPreset = element.exitAnimation?.preset || 'fade';

  // Get Framer Motion variants
  const variants = getVariantsForElement(entryPreset, loopPreset, exitPreset);

  // Position and transform styles
  const elementStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${element.x * 100}%`,
    top: `${element.y * 100}%`,
    width: `${element.width * 100}%`,
    height: `${element.height * 100}%`,
    transform: `rotate(${element.rotation}deg)`,
    opacity: element.opacity,
    zIndex: element.zIndex,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
  };

  // Resolve dynamic transitions based on the active phase
  let currentTransition = undefined;
  if (phase === 'visible') {
    currentTransition = {
      ...(variants.visible.transition || {}),
      delay: element.entryAnimation?.delay || 0,
      duration: element.entryAnimation?.duration || 0.4,
    };
  } else if (phase === 'loop') {
    currentTransition = variants.loop.transition;
  } else if (phase === 'exit') {
    currentTransition = {
      ...(variants.exit.transition || {}),
      duration: element.exitAnimation?.duration || 0.3,
    };
  }

  // 1. TEXT ELEMENT RENDERER
  if (element.type === 'text' && element.text) {
    const {
      content,
      fontFamily,
      fontSize,
      fontWeight = 400,
      color,
      backgroundColor = 'transparent',
      padding = 0,
      borderRadius = 0,
      letterSpacing = 0,
      textTransform = 'none',
      textAlign = 'center',
      textShadow,
      gradientColors,
      strokeColor,
      strokeWidth = 0,
    } = element.text;

    const isShimmer = loopPreset === 'shimmer' && phase === 'loop';

    // Build text styles
    const textStyle: React.CSSProperties = {
      fontFamily: fontFamily || 'Inter',
      fontSize: `${fontSize * scaleFactor}px`,
      fontWeight,
      textAlign,
      textTransform,
      letterSpacing: letterSpacing ? `${letterSpacing * scaleFactor}px` : undefined,
      textShadow,
      padding: padding ? `${padding * scaleFactor}px` : undefined,
      borderRadius: borderRadius ? `${borderRadius * scaleFactor}px` : undefined,
      backgroundColor,
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center',
    };

    // Apply text stroke if present
    if (strokeColor && strokeWidth > 0) {
      (textStyle as any).WebkitTextStroke = `${strokeWidth * scaleFactor}px ${strokeColor}`;
    }

    // Apply gradient text or shimmer gradient text
    if (isShimmer) {
      textStyle.background = `linear-gradient(90deg, ${color} 30%, #ffffff 50%, ${color} 70%)`;
      textStyle.backgroundSize = '200% auto';
      (textStyle as any).WebkitBackgroundClip = 'text';
      (textStyle as any).WebkitTextFillColor = 'transparent';
      textStyle.backgroundClip = 'text';
    } else if (gradientColors && gradientColors.length > 0) {
      textStyle.background = `linear-gradient(135deg, ${gradientColors.join(', ')})`;
      (textStyle as any).WebkitBackgroundClip = 'text';
      (textStyle as any).WebkitTextFillColor = 'transparent';
      textStyle.backgroundClip = 'text';
    } else {
      textStyle.color = color;
    }

    const textClassName = isShimmer ? 'mg-shimmer-text' : '';

    return (
      <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
        <motion.div
          className={textClassName}
          style={textStyle}
          initial="hidden"
          animate={phase}
          variants={variants}
          transition={currentTransition}
        >
          {content}
        </motion.div>
      </div>
    );
  }

  // 2. SHAPE ELEMENT RENDERER
  if (element.type === 'shape' && element.shape) {
    const { kind, fill, stroke, strokeWidth = 0, borderRadius = 0 } = element.shape;

    const isShimmer = loopPreset === 'shimmer' && phase === 'loop';

    // Base shape styles
    const shapeStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      border: stroke && strokeWidth > 0 ? `${strokeWidth * scaleFactor}px solid ${stroke}` : undefined,
    };

    // Apply background fill (supports solid color and gradients)
    if (isShimmer) {
      shapeStyle.background = `linear-gradient(90deg, ${fill} 30%, rgba(255,255,255,0.4) 50%, ${fill} 70%)`;
      shapeStyle.backgroundSize = '200% auto';
    } else {
      shapeStyle.background = fill;
    }

    const shapeClassName = isShimmer ? 'mg-shimmer-shape' : '';

    // Handle different kinds of shapes
    if (kind === 'rectangle') {
      shapeStyle.borderRadius = borderRadius ? `${borderRadius * scaleFactor}px` : undefined;
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={shapeStyle}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          />
        </div>
      );
    }

    if (kind === 'circle') {
      shapeStyle.borderRadius = '50%';
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={shapeStyle}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          />
        </div>
      );
    }

    if (kind === 'triangle') {
      shapeStyle.clipPath = 'polygon(50% 0%, 0% 100%, 100% 100%)';
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={shapeStyle}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          />
        </div>
      );
    }

    if (kind === 'star') {
      // 5-point star polygon clip path
      shapeStyle.clipPath = 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)';
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={shapeStyle}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          />
        </div>
      );
    }

    if (kind === 'hexagon') {
      shapeStyle.clipPath = 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)';
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={shapeStyle}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          />
        </div>
      );
    }

    if (kind === 'arrow') {
      // Arrow pointing right inside an SVG path
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          >
            <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
              <path
                d="M 10,40 L 60,40 L 60,15 L 90,50 L 60,85 L 60,60 L 10,60 Z"
                fill={fill}
                stroke={stroke || 'transparent'}
                strokeWidth={strokeWidth ? strokeWidth * scaleFactor : 0}
              />
            </svg>
          </motion.div>
        </div>
      );
    }

    if (kind === 'line') {
      // Simple line div
      const lineStyle: React.CSSProperties = {
        width: '100%',
        height: `${(strokeWidth || 4) * scaleFactor}px`,
        backgroundColor: fill || stroke || '#ffffff',
        borderRadius: '2px',
      };
      return (
        <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
          <motion.div
            className={shapeClassName}
            style={lineStyle}
            initial="hidden"
            animate={phase}
            variants={variants}
            transition={currentTransition}
          />
        </div>
      );
    }
  }

  // 3. ICON ELEMENT RENDERER
  if (element.type === 'icon' && element.icon) {
    const { name, color, size } = element.icon;
    const LucideIconComponent = (LucideIcons as any)[name] || LucideIcons.HelpCircle;
    const scaledSize = size * scaleFactor;

    return (
      <div style={{ ...elementStyle, ...containerStyles[entryPreset] }}>
        <motion.div
          initial="hidden"
          animate={phase}
          variants={variants}
          transition={currentTransition}
        >
          <LucideIconComponent color={color} size={scaledSize} />
        </motion.div>
      </div>
    );
  }

  // Fallback default renderer
  return null;
}
