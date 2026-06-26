export type XfadeTransition =
  | 'fade' | 'fadeblack' | 'fadewhite' | 'fadegrays'
  | 'wipeleft' | 'wiperight' | 'wipeup' | 'wipedown'
  | 'wipetl' | 'wipetr' | 'wipebl' | 'wipebr'
  | 'slideleft' | 'slideright' | 'slideup' | 'slidedown'
  | 'smoothleft' | 'smoothright' | 'smoothup' | 'smoothdown'
  | 'circleopen' | 'circleclose' | 'circlecrop'
  | 'rectcrop' | 'vertopen' | 'vertclose' | 'horzopen' | 'horzclose'
  | 'diagtl' | 'diagtr' | 'diagbl' | 'diagbr'
  | 'hlslice' | 'hrslice' | 'vuslice' | 'vdslice'
  | 'dissolve' | 'pixelize' | 'distance' | 'radial'
  | 'hblur' | 'squeezeh' | 'squeezev' | 'zoomin'
  | 'custom';

export interface Transition {
  id: string;
  type: XfadeTransition;
  durationFrames: number;        // default: fps * 0.5 (half second)
  betweenClipA: string;          // clipId of the outgoing clip
  betweenClipB: string;          // clipId of the incoming clip
  trackId: string;
  // Custom expr (only used when type='custom')
  customExpr?: string;
  // Easing applied on top (visual only in preview, baked via expr in export)
  easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'bounce' | 'elastic';
}
