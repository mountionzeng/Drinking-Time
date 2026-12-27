import { useCallback } from "react";
import type { AdoptPeerClip } from "@shared/collaborationVideoTrack";
import { trpc } from "@/lib/trpc";

export function useCollaborationVideoTracks(storyId: number | null | undefined, enabled: boolean) {
  const scope = storyId ?? 0;
  const active = enabled && scope > 0;
  const query = trpc.storyMailbox.peerVideoTracks.useQuery({ storyId: scope }, {
    enabled: active,
    retry: false,
    refetchInterval: query => query.state.data?.hasPeers ? 30_000 : 60_000,
    refetchOnWindowFocus: "always",
  });
  return {
    tracks: active ? query.data?.tracks ?? [] : [],
    syncFailed: active && query.isError,
  };
}
export function useAdoptPeerClip() {
  const { mutateAsync } = trpc.storyMailbox.adoptPeerClip.useMutation({ retry: false });
  const { mutateAsync: copyAsset } = trpc.storyMailbox.adoptPeerAsset.useMutation({ retry: false });
  const { mutateAsync: copyMedia } = trpc.storyMailbox.adoptPeerMedia.useMutation({ retry: false });
  const utils = trpc.useUtils();
  return useCallback(async (input: AdoptPeerClip) => {
    try {
      if (input.startFrame !== undefined && input.clipId.startsWith("asset:")) await copyAsset({ ...input, startFrame: input.startFrame });
      else if (/^(audio|subtitle):/.test(input.clipId)) await copyMedia({ ...input, layer: 0 });
      else await mutateAsync(input);
    }
    finally {
      const scope = { storyId: input.storyId };
      await Promise.all([utils.storyAgent.storyMaterialState.invalidate(scope),
        utils.timelineMedia.audioAssetLibrary.invalidate(scope), utils.memoryWarehouse.forStory.invalidate(scope),
        utils.storyAgent.storyVideoAssets.invalidate(scope), utils.storyMailbox.peerVideoTracks.invalidate(scope)]);
    }
  }, [mutateAsync, copyAsset, copyMedia, utils]);
}
