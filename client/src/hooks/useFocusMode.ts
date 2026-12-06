import { useEffect, useState } from 'react';
import { useConfigStore } from '../stores/configStore';

// In a real implementation, we'd use a Capacitor plugin like @capacitor-community/native-audio or similar volume control
// import { VolumeControl } from '@capacitor-community/volume-control';

export function useFocusMode(userId: string | null) {
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    if (!userId) return;

    const baseWsUrl = useConfigStore.getState().wsUrl || import.meta.env.VITE_WS_URL || 'wss://attendx-backend-fh6k.onrender.com/ws';
    const wsUrl = baseWsUrl.includes('?') ? `${baseWsUrl}&userId=${userId}` : `${baseWsUrl}?userId=${userId}`;
    const ws = new WebSocket(wsUrl);

    ws.onmessage = async (event) => {
      let data: any;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'FOCUS_MODE_ON') {
        setIsMuted(true);
        // await VolumeControl.setVolume({ volume: 0 }); // Mute device
        console.log("Device muted for class start");
      } else if (data.type === 'FOCUS_MODE_OFF') {
        setIsMuted(false);
        // await VolumeControl.setVolume({ volume: 1 }); // Restore volume
        console.log("Device volume restored");
      }
    };

    return () => {
      ws.close();
    };
  }, [userId]);

  const overrideMute = () => {
    setIsMuted(false);
    // VolumeControl.setVolume({ volume: 1 });
    console.log("User overrode mute manually");
  };

  return { isMuted, overrideMute };
}


