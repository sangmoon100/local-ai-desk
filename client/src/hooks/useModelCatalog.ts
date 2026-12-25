import { useCallback, useEffect, useState } from "react";
import { modelApi } from "../lib/api";
import type { LocalModel, ModelCatalog, ProviderId } from "../types/chat";

interface ActiveModel {
  provider: ProviderId;
  modelKey: string | null;
}

interface UseModelCatalogOptions {
  onError: (message: string | null) => void;
}

/** 설치된 모델 카탈로그와 활성 Provider/모델 및 전환 상태를 관리한다. */
export function useModelCatalog({ onError }: UseModelCatalogOptions) {
  const [models, setModels] = useState<LocalModel[]>([]);
  const [active, setActive] = useState<ActiveModel>({
    provider: "lmstudio",
    modelKey: null,
  });
  const [isSwitching, setIsSwitching] = useState(false);

  const applyCatalog = useCallback(
    (
      catalog: ModelCatalog,
      preferred?: { provider: ProviderId; modelKey: string },
    ) => {
      setModels(catalog.models);
      setActive((current) => {
        // 요청한 모델 → 이전 활성 모델 → 첫 로드 모델 순으로 유효한 선택을 유지한다.
        const selected =
          (preferred &&
            catalog.models.find(
              (model) =>
                model.provider === preferred.provider && model.modelKey === preferred.modelKey,
            )) ??
          catalog.models.find(
            (model) =>
              model.loaded &&
              model.provider === current.provider &&
              model.modelKey === current.modelKey,
          ) ??
          catalog.models.find((model) => model.loaded);

        return {
          provider: selected?.provider ?? preferred?.provider ?? "lmstudio",
          modelKey: selected?.modelKey ?? null,
        };
      });
    },
    [],
  );

  const refreshModels = useCallback(async () => {
    try {
      applyCatalog(await modelApi.list());
    } catch (modelError) {
      onError(modelError instanceof Error ? modelError.message : "모델 목록을 불러오지 못했습니다.");
    }
  }, [applyCatalog, onError]);

  useEffect(() => {
    void refreshModels();
  }, [refreshModels]);

  const selectModel = useCallback(
    async (provider: ProviderId, modelKey: string, blocked: boolean): Promise<void> => {
      // 같은 모델 재전환과 스트리밍·전환 중의 VRAM 경쟁을 클라이언트에서도 막는다.
      if (
        !modelKey ||
        (provider === active.provider && modelKey === active.modelKey) ||
        isSwitching ||
        blocked
      ) {
        return;
      }

      onError(null);
      setIsSwitching(true);
      try {
        // 전환 성공 후 서버 카탈로그를 다시 읽어 실제 로드 결과만 선택한다.
        await modelApi.switchTo(provider, modelKey);
        applyCatalog(await modelApi.list(), { provider, modelKey });
      } catch (switchError) {
        onError(
          switchError instanceof Error ? switchError.message : "모델을 전환하지 못했습니다.",
        );
        await refreshModels();
      } finally {
        setIsSwitching(false);
      }
    },
    [active, applyCatalog, isSwitching, onError, refreshModels],
  );

  return {
    models,
    activeModelKey: active.modelKey,
    activeProvider: active.provider,
    isSwitching,
    selectModel,
    refreshModels,
  };
}
