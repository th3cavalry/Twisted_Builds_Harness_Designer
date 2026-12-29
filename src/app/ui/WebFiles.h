// SPDX-License-Identifier: GPL-3.0-or-later
// Browser build only: files go in by upload and out by download.
#pragma once
#ifdef Q_OS_WASM
#include <emscripten.h>
#include <QByteArray>
#include <QDir>
#include <QFile>
#include <QFileDialog>
#include <QFileInfo>
#include <QString>

namespace tbh::app::web {

// A path in the page's in-memory file system.
inline QString scratchPath(const QString &fileName)
{
    const QString folder = QStringLiteral("/tmp/web-files");
    QDir().mkpath(folder);
    return folder + u'/' + QFileInfo(fileName).fileName();
}

inline bool download(const QString &path)
{
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly))
        return false;
    QFileDialog::saveFileContent(file.readAll(), QFileInfo(path).fileName());
    return true;
}

// Makes the browser ask before the tab is closed or reloaded while there are unsaved changes.
// The flag lives in JavaScript, so the browser never has to call back into the program.
inline void setUnsaved(bool unsaved)
{
    EM_ASM(
        {
            if (!window.tbhGuarded) {
                window.tbhGuarded = true;
                window.addEventListener("beforeunload", function(event) {
                    if (window.tbhUnsaved) {
                        event.preventDefault();
                        event.returnValue = true;
                    }
                });
            }
            window.tbhUnsaved = !!$0;
        },
        int(unsaved));
}

} // namespace tbh::app::web
#endif
