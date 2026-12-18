/**
 * モーダル内からのドラッグ（文字選択等）でカーソルが背景オーバーレイに出た際に
 * モーダルが誤って閉じてしまうのを防ぐための安全な背景イベント props を生成する。
 * 押下開始とクリック完了の両方が背景そのもの（e.target === e.currentTarget）のときのみ閉じる。
 */
export const createSafeBackdropProps = (onClose) => ({
  onMouseDown: (e) => {
    e.currentTarget.dataset.backdropPress = e.target === e.currentTarget ? '1' : '0';
  },
  onTouchStart: (e) => {
    e.currentTarget.dataset.backdropPress = e.target === e.currentTarget ? '1' : '0';
  },
  onClick: (e) => {
    const startedOnBackdrop = e.currentTarget.dataset.backdropPress === '1';
    e.currentTarget.dataset.backdropPress = '0';
    if (startedOnBackdrop && e.target === e.currentTarget) {
      onClose?.(e);
    }
  },
});
