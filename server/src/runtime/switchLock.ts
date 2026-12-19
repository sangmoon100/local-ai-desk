/** 모델 로드/언로드가 겹치지 않도록 프로세스 메모리에서 한 번에 하나만 허용한다. */
export class SwitchLock {
  private active = false;

  get isLocked(): boolean {
    return this.active;
  }

  /** 잠금이 비어 있을 때만 획득하고 성공 여부를 즉시 반환한다. */
  tryAcquire(): boolean {
    if (this.active) return false;
    this.active = true;
    return true;
  }

  /** 현재 모델 전환이 완료된 뒤 다음 요청이 진행될 수 있게 해제한다. */
  release(): void {
    this.active = false;
  }
}
