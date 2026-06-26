import React from 'react';
import { XfadeTransition } from '../../shared/types/transition';

interface TransitionPreviewCardProps {
  transitionType: XfadeTransition;
  width?: number;
  height?: number;
  animating: boolean;
}

const PREVIEW_CSS = `
/* All animations use a 2.0s looping cycle:
   0% - 20%: Clip A is fully visible (resting state)
   20% - 70%: Transition takes place
   70% - 100%: Clip B is fully visible (resting state)
*/

/* Fade Group */
@keyframes clipai-trans-fade {
  0%, 20% { opacity: 0; }
  70%, 100% { opacity: 1; }
}
.clipai-anim-fade {
  animation: clipai-trans-fade 2s infinite ease-in-out;
}

@keyframes clipai-trans-fadeblack-A {
  0%, 20% { opacity: 1; }
  45%, 100% { opacity: 0; }
}
@keyframes clipai-trans-fadeblack-B {
  0%, 45% { opacity: 0; }
  70%, 100% { opacity: 1; }
}
.clipai-anim-fadeblack-A {
  animation: clipai-trans-fadeblack-A 2s infinite ease-in-out;
}
.clipai-anim-fadeblack-B {
  animation: clipai-trans-fadeblack-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-fadegrays {
  0%, 20% { opacity: 0; filter: grayscale(0) contrast(1); }
  45% { opacity: 0.5; filter: grayscale(1) contrast(0.8); }
  70%, 100% { opacity: 1; filter: grayscale(0) contrast(1); }
}
.clipai-anim-fadegrays {
  animation: clipai-trans-fadegrays 2s infinite ease-in-out;
}

@keyframes clipai-trans-dissolve {
  0%, 20% { opacity: 0; filter: opacity(0) blur(2px); }
  45% { opacity: 0.5; filter: opacity(0.6) blur(4px); }
  70%, 100% { opacity: 1; filter: opacity(1) blur(0); }
}
.clipai-anim-dissolve {
  animation: clipai-trans-dissolve 2s infinite ease-in-out;
}

/* Wipe Group */
@keyframes clipai-trans-wipeleft {
  0%, 20% { clip-path: inset(0 0 0 100%); }
  70%, 100% { clip-path: inset(0 0 0 0%); }
}
.clipai-anim-wipeleft {
  animation: clipai-trans-wipeleft 2s infinite ease-in-out;
}

@keyframes clipai-trans-wiperight {
  0%, 20% { clip-path: inset(0 100% 0 0); }
  70%, 100% { clip-path: inset(0 0 0 0%); }
}
.clipai-anim-wiperight {
  animation: clipai-trans-wiperight 2s infinite ease-in-out;
}

@keyframes clipai-trans-wipeup {
  0%, 20% { clip-path: inset(100% 0 0 0); }
  70%, 100% { clip-path: inset(0 0 0 0%); }
}
.clipai-anim-wipeup {
  animation: clipai-trans-wipeup 2s infinite ease-in-out;
}

@keyframes clipai-trans-wipedown {
  0%, 20% { clip-path: inset(0 0 100% 0); }
  70%, 100% { clip-path: inset(0 0 0 0%); }
}
.clipai-anim-wipedown {
  animation: clipai-trans-wipedown 2s infinite ease-in-out;
}

@keyframes clipai-trans-wipetl {
  0%, 20% { clip-path: polygon(0 0, 0 0, 0 0); }
  70%, 100% { clip-path: polygon(0 0, 200% 0, 0 200%); }
}
.clipai-anim-wipetl {
  animation: clipai-trans-wipetl 2s infinite ease-in-out;
}

@keyframes clipai-trans-wipetr {
  0%, 20% { clip-path: polygon(100% 0, 100% 0, 100% 0); }
  70%, 100% { clip-path: polygon(100% 0, -100% 0, 100% 200%); }
}
.clipai-anim-wipetr {
  animation: clipai-trans-wipetr 2s infinite ease-in-out;
}

@keyframes clipai-trans-wipebl {
  0%, 20% { clip-path: polygon(0 100%, 0 100%, 0 100%); }
  70%, 100% { clip-path: polygon(0 100%, 0 -100%, 200% 100%); }
}
.clipai-anim-wipebl {
  animation: clipai-trans-wipebl 2s infinite ease-in-out;
}

@keyframes clipai-trans-wipebr {
  0%, 20% { clip-path: polygon(100% 100%, 100% 100%, 100% 100%); }
  70%, 100% { clip-path: polygon(100% 100%, -100% 100%, 100% -100%); }
}
.clipai-anim-wipebr {
  animation: clipai-trans-wipebr 2s infinite ease-in-out;
}

/* Slices (Horizontal/Vertical) */
@keyframes clipai-trans-slice-odd {
  0%, 20% { transform: translateX(100%); }
  70%, 100% { transform: translateX(0%); }
}
@keyframes clipai-trans-slice-even {
  0%, 20% { transform: translateX(-100%); }
  70%, 100% { transform: translateX(0%); }
}
.clipai-anim-slice-odd {
  animation: clipai-trans-slice-odd 2s infinite ease-in-out;
}
.clipai-anim-slice-even {
  animation: clipai-trans-slice-even 2s infinite ease-in-out;
}

@keyframes clipai-trans-vslice-odd {
  0%, 20% { transform: translateY(100%); }
  70%, 100% { transform: translateY(0%); }
}
@keyframes clipai-trans-vslice-even {
  0%, 20% { transform: translateY(-100%); }
  70%, 100% { transform: translateY(0%); }
}
.clipai-anim-vslice-odd {
  animation: clipai-trans-vslice-odd 2s infinite ease-in-out;
}
.clipai-anim-vslice-even {
  animation: clipai-trans-vslice-even 2s infinite ease-in-out;
}

/* Slide Group */
@keyframes clipai-trans-slideleft-A {
  0%, 20% { transform: translateX(0%); }
  70%, 100% { transform: translateX(-100%); }
}
@keyframes clipai-trans-slideleft-B {
  0%, 20% { transform: translateX(100%); }
  70%, 100% { transform: translateX(0%); }
}
.clipai-anim-slideleft-A {
  animation: clipai-trans-slideleft-A 2s infinite ease-in-out;
}
.clipai-anim-slideleft-B {
  animation: clipai-trans-slideleft-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-slideright-A {
  0%, 20% { transform: translateX(0%); }
  70%, 100% { transform: translateX(100%); }
}
@keyframes clipai-trans-slideright-B {
  0%, 20% { transform: translateX(-100%); }
  70%, 100% { transform: translateX(0%); }
}
.clipai-anim-slideright-A {
  animation: clipai-trans-slideright-A 2s infinite ease-in-out;
}
.clipai-anim-slideright-B {
  animation: clipai-trans-slideright-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-slideup-A {
  0%, 20% { transform: translateY(0%); }
  70%, 100% { transform: translateY(-100%); }
}
@keyframes clipai-trans-slideup-B {
  0%, 20% { transform: translateY(100%); }
  70%, 100% { transform: translateY(0%); }
}
.clipai-anim-slideup-A {
  animation: clipai-trans-slideup-A 2s infinite ease-in-out;
}
.clipai-anim-slideup-B {
  animation: clipai-trans-slideup-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-slidedown-A {
  0%, 20% { transform: translateY(0%); }
  70%, 100% { transform: translateY(100%); }
}
@keyframes clipai-trans-slidedown-B {
  0%, 20% { transform: translateY(-100%); }
  70%, 100% { transform: translateY(0%); }
}
.clipai-anim-slidedown-A {
  animation: clipai-trans-slidedown-A 2s infinite ease-in-out;
}
.clipai-anim-slidedown-B {
  animation: clipai-trans-slidedown-B 2s infinite ease-in-out;
}

/* Smooth (Slides with blurs) */
@keyframes clipai-trans-smoothleft-A {
  0%, 20% { transform: translateX(0%); filter: blur(0px); }
  70%, 100% { transform: translateX(-100%); filter: blur(2px); }
}
@keyframes clipai-trans-smoothleft-B {
  0%, 20% { transform: translateX(100%); filter: blur(2px); }
  70%, 100% { transform: translateX(0%); filter: blur(0px); }
}
.clipai-anim-smoothleft-A {
  animation: clipai-trans-smoothleft-A 2s infinite ease-in-out;
}
.clipai-anim-smoothleft-B {
  animation: clipai-trans-smoothleft-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-smoothright-A {
  0%, 20% { transform: translateX(0%); filter: blur(0px); }
  70%, 100% { transform: translateX(100%); filter: blur(2px); }
}
@keyframes clipai-trans-smoothright-B {
  0%, 20% { transform: translateX(-100%); filter: blur(2px); }
  70%, 100% { transform: translateX(0%); filter: blur(0px); }
}
.clipai-anim-smoothright-A {
  animation: clipai-trans-smoothright-A 2s infinite ease-in-out;
}
.clipai-anim-smoothright-B {
  animation: clipai-trans-smoothright-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-smoothup-A {
  0%, 20% { transform: translateY(0%); filter: blur(0px); }
  70%, 100% { transform: translateY(-100%); filter: blur(2px); }
}
@keyframes clipai-trans-smoothup-B {
  0%, 20% { transform: translateY(100%); filter: blur(2px); }
  70%, 100% { transform: translateY(0%); filter: blur(0px); }
}
.clipai-anim-smoothup-A {
  animation: clipai-trans-smoothup-A 2s infinite ease-in-out;
}
.clipai-anim-smoothup-B {
  animation: clipai-trans-smoothup-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-smoothdown-A {
  0%, 20% { transform: translateY(0%); filter: blur(0px); }
  70%, 100% { transform: translateY(100%); filter: blur(2px); }
}
@keyframes clipai-trans-smoothdown-B {
  0%, 20% { transform: translateY(-100%); filter: blur(2px); }
  70%, 100% { transform: translateY(0%); filter: blur(0px); }
}
.clipai-anim-smoothdown-A {
  animation: clipai-trans-smoothdown-A 2s infinite ease-in-out;
}
.clipai-anim-smoothdown-B {
  animation: clipai-trans-smoothdown-B 2s infinite ease-in-out;
}

/* Shapes Group (Iris/Circle/Rect/Splits/Diag) */
@keyframes clipai-trans-circleopen {
  0%, 20% { clip-path: circle(0% at 50% 50%); }
  70%, 100% { clip-path: circle(120% at 50% 50%); }
}
.clipai-anim-circleopen {
  animation: clipai-trans-circleopen 2s infinite ease-in-out;
}

@keyframes clipai-trans-circleclose {
  0%, 20% { clip-path: circle(120% at 50% 50%); }
  70%, 100% { clip-path: circle(0% at 50% 50%); }
}
.clipai-anim-circleclose {
  animation: clipai-trans-circleclose 2s infinite ease-in-out;
}

@keyframes clipai-trans-rectcrop {
  0%, 20% { clip-path: inset(50% 50% 50% 50%); }
  70%, 100% { clip-path: inset(0% 0% 0% 0%); }
}
.clipai-anim-rectcrop {
  animation: clipai-trans-rectcrop 2s infinite ease-in-out;
}

@keyframes clipai-trans-vertopen {
  0%, 20% { clip-path: inset(0 50% 0 50%); }
  70%, 100% { clip-path: inset(0 0 0 0); }
}
.clipai-anim-vertopen {
  animation: clipai-trans-vertopen 2s infinite ease-in-out;
}

@keyframes clipai-trans-vertclose {
  0%, 20% { clip-path: inset(0 0 0 0); }
  70%, 100% { clip-path: inset(0 50% 0 50%); }
}
.clipai-anim-vertclose {
  animation: clipai-trans-vertclose 2s infinite ease-in-out;
}

@keyframes clipai-trans-horzopen {
  0%, 20% { clip-path: inset(50% 0 50% 0); }
  70%, 100% { clip-path: inset(0 0 0 0); }
}
.clipai-anim-horzopen {
  animation: clipai-trans-horzopen 2s infinite ease-in-out;
}

@keyframes clipai-trans-horzclose {
  0%, 20% { clip-path: inset(0 0 0 0); }
  70%, 100% { clip-path: inset(50% 0 50% 0); }
}
.clipai-anim-horzclose {
  animation: clipai-trans-horzclose 2s infinite ease-in-out;
}

/* Special Group */
@keyframes clipai-trans-pixelize {
  0%, 20% { opacity: 0; filter: contrast(300%) brightness(150%) blur(5px); }
  45% { opacity: 0.6; filter: contrast(200%) brightness(120%) blur(2px); }
  70%, 100% { opacity: 1; filter: contrast(100%) brightness(100%) blur(0); }
}
.clipai-anim-pixelize {
  animation: clipai-trans-pixelize 2s infinite steps(6);
}

@keyframes clipai-trans-distance-A {
  0%, 20% { transform: scale(1); opacity: 1; }
  70%, 100% { transform: scale(0.5); opacity: 0; }
}
@keyframes clipai-trans-distance-B {
  0%, 20% { transform: scale(1.5); opacity: 0; }
  70%, 100% { transform: scale(1); opacity: 1; }
}
.clipai-anim-distance-A {
  animation: clipai-trans-distance-A 2s infinite ease-in-out;
}
.clipai-anim-distance-B {
  animation: clipai-trans-distance-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-hblur {
  0%, 20% { opacity: 0; filter: blur(10px); }
  70%, 100% { opacity: 1; filter: blur(0px); }
}
.clipai-anim-hblur {
  animation: clipai-trans-hblur 2s infinite ease-in-out;
}

@keyframes clipai-trans-squeezeh-A {
  0%, 20% { transform: scaleX(1); }
  70%, 100% { transform: scaleX(0); }
}
@keyframes clipai-trans-squeezeh-B {
  0%, 20% { transform: scaleX(0); }
  70%, 100% { transform: scaleX(1); }
}
.clipai-anim-squeezeh-A {
  animation: clipai-trans-squeezeh-A 2s infinite ease-in-out;
}
.clipai-anim-squeezeh-B {
  animation: clipai-trans-squeezeh-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-squeezev-A {
  0%, 20% { transform: scaleY(1); }
  70%, 100% { transform: scaleY(0); }
}
@keyframes clipai-trans-squeezev-B {
  0%, 20% { transform: scaleY(0); }
  70%, 100% { transform: scaleY(1); }
}
.clipai-anim-squeezev-A {
  animation: clipai-trans-squeezev-A 2s infinite ease-in-out;
}
.clipai-anim-squeezev-B {
  animation: clipai-trans-squeezev-B 2s infinite ease-in-out;
}

@keyframes clipai-trans-zoomin {
  0%, 20% { transform: scale(0); opacity: 0; }
  70%, 100% { transform: scale(1); opacity: 1; }
}
.clipai-anim-zoomin {
  animation: clipai-trans-zoomin 2s infinite cubic-bezier(0.175, 0.885, 0.32, 1.275);
}

@keyframes clipai-trans-custom {
  0%, 20% { opacity: 0; background-color: #ef4444; }
  45% { opacity: 0.8; background-color: #f59e0b; }
  70%, 100% { opacity: 1; background-color: inherit; }
}
.clipai-anim-custom {
  animation: clipai-trans-custom 2s infinite ease-in-out;
}
`;

export default function TransitionPreviewCard({
  transitionType,
  width = 80,
  height = 45,
  animating,
}: TransitionPreviewCardProps) {
  // Inject keyframe style block once
  React.useEffect(() => {
    const styleId = 'clipai-transition-keyframes';
    if (!document.getElementById(styleId)) {
      const styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.innerHTML = PREVIEW_CSS;
      document.head.appendChild(styleEl);
    }
  }, []);

  const cardStyle: React.CSSProperties = {
    width: `${width}px`,
    height: `${height}px`,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: '4px',
    backgroundColor: '#000000',
    border: '1px solid #27272a',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    userSelect: 'none',
  };

  const aStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 'bold',
    fontSize: `${width * 0.22}px`,
    color: 'rgba(255,255,255,0.7)',
    zIndex: 1,
    transformOrigin: 'center center',
  };

  const bStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 'bold',
    fontSize: `${width * 0.22}px`,
    color: 'rgba(255,255,255,0.7)',
    zIndex: 2,
    transformOrigin: 'center center',
  };

  // Resolve CSS classes to apply for animation
  let aClass = 'bg-purple-600';
  let bClass = 'bg-teal-500';

  if (animating) {
    if (transitionType === 'fade') {
      bClass += ' clipai-anim-fade';
    } else if (transitionType === 'fadeblack') {
      aClass += ' clipai-anim-fadeblack-A';
      bClass += ' clipai-anim-fadeblack-B';
    } else if (transitionType === 'fadewhite') {
      // Re-use fadeblack styling but on white bg
      aClass += ' clipai-anim-fadeblack-A';
      bClass += ' clipai-anim-fadeblack-B';
    } else if (transitionType === 'fadegrays') {
      bClass += ' clipai-anim-fadegrays';
    } else if (transitionType === 'dissolve') {
      bClass += ' clipai-anim-dissolve';
    } else if (transitionType === 'wipeleft') {
      bClass += ' clipai-anim-wipeleft';
    } else if (transitionType === 'wiperight') {
      bClass += ' clipai-anim-wiperight';
    } else if (transitionType === 'wipeup') {
      bClass += ' clipai-anim-wipeup';
    } else if (transitionType === 'wipedown') {
      bClass += ' clipai-anim-wipedown';
    } else if (transitionType === 'wipetl') {
      bClass += ' clipai-anim-wipetl';
    } else if (transitionType === 'wipetr') {
      bClass += ' clipai-anim-wipetr';
    } else if (transitionType === 'wipebl') {
      bClass += ' clipai-anim-wipebl';
    } else if (transitionType === 'wipebr') {
      bClass += ' clipai-anim-wipebr';
    } else if (transitionType === 'slideleft') {
      aClass += ' clipai-anim-slideleft-A';
      bClass += ' clipai-anim-slideleft-B';
    } else if (transitionType === 'slideright') {
      aClass += ' clipai-anim-slideright-A';
      bClass += ' clipai-anim-slideright-B';
    } else if (transitionType === 'slideup') {
      aClass += ' clipai-anim-slideup-A';
      bClass += ' clipai-anim-slideup-B';
    } else if (transitionType === 'slidedown') {
      aClass += ' clipai-anim-slidedown-A';
      bClass += ' clipai-anim-slidedown-B';
    } else if (transitionType === 'smoothleft') {
      aClass += ' clipai-anim-smoothleft-A';
      bClass += ' clipai-anim-smoothleft-B';
    } else if (transitionType === 'smoothright') {
      aClass += ' clipai-anim-smoothright-A';
      bClass += ' clipai-anim-smoothright-B';
    } else if (transitionType === 'smoothup') {
      aClass += ' clipai-anim-smoothup-A';
      bClass += ' clipai-anim-smoothup-B';
    } else if (transitionType === 'smoothdown') {
      aClass += ' clipai-anim-smoothdown-A';
      bClass += ' clipai-anim-smoothdown-B';
    } else if (transitionType === 'circleopen' || transitionType === 'circlecrop') {
      bClass += ' clipai-anim-circleopen';
    } else if (transitionType === 'circleclose') {
      // Circle close does target on top A
      aClass = 'bg-purple-600 z-10';
      bClass = 'bg-teal-500 z-30 clipai-anim-circleclose';
    } else if (transitionType === 'rectcrop') {
      bClass += ' clipai-anim-rectcrop';
    } else if (transitionType === 'vertopen' || transitionType === 'horzopen') {
      bClass += ' clipai-anim-vertopen';
    } else if (transitionType === 'vertclose' || transitionType === 'horzclose') {
      aClass = 'bg-purple-600 z-10';
      bClass = 'bg-teal-500 z-30 clipai-anim-vertclose';
    } else if (transitionType === 'diagtl') {
      bClass += ' clipai-anim-wipetl';
    } else if (transitionType === 'diagtr') {
      bClass += ' clipai-anim-wipetr';
    } else if (transitionType === 'diagbl') {
      bClass += ' clipai-anim-wipebl';
    } else if (transitionType === 'diagbr') {
      bClass += ' clipai-anim-wipebr';
    } else if (transitionType === 'pixelize') {
      bClass += ' clipai-anim-pixelize';
    } else if (transitionType === 'distance') {
      aClass += ' clipai-anim-distance-A';
      bClass += ' clipai-anim-distance-B';
    } else if (transitionType === 'hblur') {
      bClass += ' clipai-anim-hblur';
    } else if (transitionType === 'squeezeh') {
      aClass += ' clipai-anim-squeezeh-A';
      bClass += ' clipai-anim-squeezeh-B';
    } else if (transitionType === 'squeezev') {
      aClass += ' clipai-anim-squeezev-A';
      bClass += ' clipai-anim-squeezev-B';
    } else if (transitionType === 'zoomin') {
      bClass += ' clipai-anim-zoomin';
    } else if (transitionType === 'custom') {
      bClass += ' clipai-anim-custom';
    }
  }

  // Double check backgrounds for special pass through
  const outerBg =
    transitionType === 'fadewhite'
      ? 'bg-white'
      : transitionType === 'fadegrays'
      ? 'bg-zinc-500'
      : 'bg-black';

  // Slices layouts (horizontal/vertical) need separate renderers
  const isSlice = ['hlslice', 'hrslice', 'vuslice', 'vdslice'].includes(transitionType);

  return (
    <div style={cardStyle} className={outerBg}>
      {/* Outgoing Clip A (Purple) */}
      <div className={aClass} style={aStyle}>
        <span>A</span>
      </div>

      {/* Incoming Clip B (Teal) */}
      {isSlice && animating ? (
        <div className="absolute inset-0 z-20 pointer-events-none">
          {transitionType.startsWith('h') ? (
            // Horizontal Slices (hlslice, hrslice)
            <div className="w-full h-full flex flex-col">
              {[0, 1, 2, 3].map((row) => (
                <div
                  key={row}
                  className={`w-full h-1/4 bg-teal-500 relative flex items-center justify-center overflow-hidden border-b border-teal-500/10 ${
                    row % 2 === 0 ? 'clipai-anim-slice-odd' : 'clipai-anim-slice-even'
                  }`}
                >
                  <span className="text-[10px] font-bold text-teal-100/50 absolute">B</span>
                </div>
              ))}
            </div>
          ) : (
            // Vertical Slices (vuslice, vdslice)
            <div className="w-full h-full flex">
              {[0, 1, 2, 3].map((col) => (
                <div
                  key={col}
                  className={`w-1/4 h-full bg-teal-500 relative flex items-center justify-center overflow-hidden border-r border-teal-500/10 ${
                    col % 2 === 0 ? 'clipai-anim-vslice-odd' : 'clipai-anim-vslice-even'
                  }`}
                >
                  <span className="text-[10px] font-bold text-teal-100/50 absolute">B</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className={bClass} style={bStyle}>
          <span>B</span>
        </div>
      )}
    </div>
  );
}
