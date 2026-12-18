import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

// 动画规则与网页版 globals.css 的 .page-enter 一致：只动透明度和位移，时间要短，
// 否则会变成人为变慢；系统开启“减弱动态效果”时全部关闭。

export const pageEnterMs = 140;

/** 系统是否开启了“减弱动态效果”，会随设置变化。 */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduced(value); }, () => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { active = false; subscription.remove(); };
  }, []);
  return reduced;
}

/** 挂载时淡入并上移 4pt。切换页面时给它换 key，就会重新播放一次。 */
export function FadeIn({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  // 动画值在组件生命周期内保持同一个对象；用 useState 的惰性初始值创建，渲染时不读 ref。
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1, duration: pageEnterMs, easing: Easing.out(Easing.quad), useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reduced]);
  return <Animated.View style={[styles.fill, style, {
    opacity: progress,
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }],
  }]}>{children}</Animated.View>;
}

/** 0 → 1 的过渡值，跟随 on 变化；减弱动态效果时直接跳到终点。不能用原生驱动的属性（圆角、高度）也能用。 */
export function useToggle(on: boolean, duration = 150) {
  const reduced = useReducedMotion();
  const [value] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    if (reduced) {
      value.setValue(on ? 1 : 0);
      return;
    }
    const animation = Animated.timing(value, {
      toValue: on ? 1 : 0, duration, easing: Easing.out(Easing.quad), useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [on, duration, reduced, value]);
  return value;
}

/** 读取中的占位块，透明度缓慢呼吸，对应网页的 animate-pulse。 */
export function usePulse() {
  const reduced = useReducedMotion();
  const [value] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) {
      value.setValue(1);
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(value, { toValue: 0.45, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(value, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduced, value]);
  return value;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
