// SPDX-License-Identifier: GPL-3.0-or-later
// Browser build only: files go in by upload and out by download.
#pragma once
#ifdef Q_OS_WASM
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

} // namespace tbh::app::web
#endif
