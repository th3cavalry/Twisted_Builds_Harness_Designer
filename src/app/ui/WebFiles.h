// SPDX-License-Identifier: GPL-3.0-or-later
// Browser build only: files go in by upload and out by download.
#pragma once
#ifdef Q_OS_WASM
#include <emscripten.h>
#include <QByteArray>
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QFileDialog>
#include <QFileInfo>
#include <QMessageBox>
#include <QPointer>
#include <QString>
#include <functional>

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
    // A plain download. QFileDialog::saveFileContent() opens a file picker in some browsers and
    // does not say when it is cancelled, so unsaved work would be taken for saved.
    const QByteArray data = file.readAll();
    const QByteArray name = QFileInfo(path).fileName().toUtf8();
    EM_ASM(
        {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([HEAPU8.slice($0, $0 + $1)]));
            link.download = UTF8ToString($2);
            link.click();
            setTimeout(function() { URL.revokeObjectURL(link.href); }, 60000);
        },
        data.constData(), int(data.size()), name.constData());
    return true;
}

// Asks for a file; `use` gets the path of a copy of it once one is chosen, unless `context`
// is gone by then.
inline void upload(QWidget *context, const QString &filter, std::function<void(const QString &path)> use)
{
    QFileDialog::getOpenFileContent(filter, [context = QPointer<QWidget>(context), use = std::move(use)](
                                                const QString &name, const QByteArray &content) {
        if (name.isEmpty() || !context)
            return;
        const QString path = scratchPath(name);
        QFile file(path);
        if (!file.open(QIODevice::WriteOnly) || file.write(content) != content.size()) {
            QMessageBox::critical(context, QCoreApplication::translate("WebFiles", "Open failed"), file.errorString());
            return;
        }
        file.close();
        use(path);
    });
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
