import React, { useState, useEffect, memo } from 'react';
import {
  Smartphone,
  Laptop,
  Tablet,
  Watch,
  Headphones,
  Gamepad2,
  Camera,
  Monitor,
  Package,
} from 'lucide-react';
import { Category } from '../../types/marketplace';
import { resolveOptimizedLocalImage } from '../../utils/imageOptimization';

interface SmartImageProps {
  src?: string;
  alt: string;
  category?: Category;
  className?: string;
  loading?: 'eager' | 'lazy';
  priority?: boolean;
  fetchPriority?: 'high' | 'low' | 'auto';
  decoding?: 'async' | 'sync' | 'auto';
  sizes?: string;
  srcSet?: string;
  width?: number;
  height?: number;
}

export const SmartImage: React.FC<SmartImageProps> = memo(
  ({
    src,
    alt,
    category = 'phones',
    className = '',
    loading,
    priority = false,
    fetchPriority,
    decoding,
    sizes,
    srcSet,
    width,
    height,
  }) => {
    const [hasError, setHasError] = useState(false);

    useEffect(() => {
      setHasError(false);
    }, [src]);

    const resolvedLoading: 'eager' | 'lazy' = priority ? 'eager' : loading ?? 'lazy';
    const resolvedFetchPriority = priority ? 'high' : fetchPriority;
    const resolvedDecoding = priority ? 'sync' : decoding ?? 'async';
    const optimized = src ? resolveOptimizedLocalImage(src) : null;
    const effectiveSizes = sizes || optimized?.defaultSizes;

    const renderIcon = () => {
      const iconCls = 'w-8 h-8 text-[#A981FF]';
      switch (category) {
        case 'laptops':
          return <Laptop className={iconCls} />;
        case 'tablets':
          return <Tablet className={iconCls} />;
        case 'smartwatches':
          return <Watch className={iconCls} />;
        case 'audio':
          return <Headphones className={iconCls} />;
        case 'gaming':
          return <Gamepad2 className={iconCls} />;
        case 'cameras':
          return <Camera className={iconCls} />;
        case 'computer_accessories':
          return <Monitor className={iconCls} />;
        case 'accessories':
          return <Package className={iconCls} />;
        default:
          return <Smartphone className={iconCls} />;
      }
    };

    if (!src || hasError) {
      return (
        <div
          role="img"
          aria-label={alt}
          className={`flex flex-col items-center justify-center bg-[#F5F0FF] text-[#4A4356] border border-[#D0BCFC]/40 p-3 text-center ${className}`}
        >
          {renderIcon()}
          <span className="mt-1.5 text-[11px] font-medium text-[#716B7B] line-clamp-1">
            {alt}
          </span>
        </div>
      );
    }

    const imgEl = (
      <img
        src={src}
        srcSet={srcSet}
        sizes={effectiveSizes}
        alt={alt}
        width={width}
        height={height}
        className={className}
        loading={resolvedLoading}
        decoding={resolvedDecoding}
        fetchPriority={resolvedFetchPriority}
        onError={() => setHasError(true)}
      />
    );

    if (optimized && !srcSet) {
      return (
        <picture className="contents">
          <source type="image/webp" srcSet={optimized.webpSrcSet} sizes={effectiveSizes} />
          {imgEl}
        </picture>
      );
    }

    return imgEl;
  }
);

SmartImage.displayName = 'SmartImage';

export default SmartImage;
