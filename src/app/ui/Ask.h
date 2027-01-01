// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include <QInputDialog>
#include <QMessageBox>

#include <functional>

// Questions and messages on top of another dialog. In the browser only one window at a time may wait for its answer
// inside exec(); a second one never gets it and both freeze. These return at once and call back instead.
namespace tbh::app::ask {

inline void tell(QWidget *parent, const QString &title, const QString &text, QMessageBox::Icon icon = QMessageBox::Warning)
{
    auto *box = new QMessageBox(icon, title, text, QMessageBox::Ok, parent);
    box->setAttribute(Qt::WA_DeleteOnClose);
    box->open();
}

inline void yes(QWidget *parent, const QString &title, const QString &text, std::function<void()> then)
{
    auto *box = new QMessageBox(QMessageBox::Question, title, text, QMessageBox::Yes | QMessageBox::No, parent);
    box->setAttribute(Qt::WA_DeleteOnClose);
    QObject::connect(box, &QMessageBox::finished, parent, [then = std::move(then)](int answer) {
        if (answer == QMessageBox::Yes)
            then();
    });
    box->open();
}

inline void text(QWidget *parent, const QString &title, const QString &label, const QString &value,
                 std::function<void(const QString &)> then)
{
    auto *box = new QInputDialog(parent);
    box->setAttribute(Qt::WA_DeleteOnClose);
    box->setWindowTitle(title);
    box->setLabelText(label);
    box->setTextValue(value);
    QObject::connect(box, &QInputDialog::textValueSelected, parent, std::move(then));
    box->open();
}

} // namespace tbh::app::ask
