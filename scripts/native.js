import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
window.NativeFiles = {
  isNative: () => Capacitor.isNativePlatform(),
  async save(blob, name) {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob);
    });
    const safeName = name.replace(/[^\p{L}\p{N}._-]/gu, '_');
    const { uri } = await Filesystem.writeFile({ path: safeName, data, directory: Directory.Cache });
    await Share.share({ title: name, url: uri, dialogTitle: 'Сохранить или отправить аудио' });
  }
};
